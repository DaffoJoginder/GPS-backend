import { getConfig } from "../../config.js";
import type { Audience } from "../../core/authorization/index.js";
import { hashPassword, randomToken, sha256 } from "../../core/crypto/index.js";
import { HttpError } from "../../core/http/index.js";
import type { RateLimiter } from "../../core/rate-limit/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { isStrongPassword, RESET_REQUEST_LIMIT } from "./auth.constants.js";
import { orgAllowsLogin, type ClientInfo } from "./auth.model.js";
import type { AuthRepos } from "./auth.repos.js";
import type { AuthNotifier } from "./auth-notifier.js";
import {
  normalizeEmail,
  parseIdentifier,
  type Identifier,
} from "./identifier.js";
import type {
  ForgotPasswordBody,
  PlatformForgotPasswordBody,
  TokenPasswordBody,
} from "./auth.validation.js";
import type { IssuedSession, SessionService } from "./session.service.js";

/** Forgot/reset password and invite acceptance: the flows that set a password from an emailed token. */
export class PasswordService {
  constructor(
    private readonly repos: AuthRepos,
    private readonly transaction: TransactionRunner<AuthRepos>,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly notifier: AuthNotifier,
  ) {}

  private assertStrong(password: string): void {
    if (!isStrongPassword(password)) {
      throw new HttpError(400, MessageKey.AUTH_WEAK_PASSWORD);
    }
  }

  private async limit(bucket: string): Promise<void> {
    const hit = await this.limiter.hit(bucket, RESET_REQUEST_LIMIT);
    if (!hit.allowed) {
      throw new HttpError(429, MessageKey.HTTP_TOO_MANY_REQUESTS, {
        retryAfterSeconds: hit.retryAfterSeconds,
      });
    }
  }

  private async createReset(
    userId: string,
    audience: Audience,
    orgId: string | null,
    to: Identifier,
  ): Promise<void> {
    const token = randomToken();
    await this.repos.resets.insert({
      user_id: userId,
      audience,
      organization_id: orgId,
      token_hash: sha256(token),
      expires_at: new Date(
        Date.now() + getConfig().auth.resetTokenTtlSeconds * 1000,
      ),
      consumed_at: null,
      created_at: new Date(),
    });
    // Not awaited: a known account must not answer slower, or differently
    // when the provider fails, than an unknown one.
    this.notifier.inBackground("password-reset", () =>
      this.notifier.sendPasswordReset(to, token, audience),
    );
  }

  /** Always 202 for a well-formed request: whether an account exists is never revealed. */
  async forgotTenant(body: ForgotPasswordBody): Promise<void> {
    const identifier = parseIdentifier(body.identifier);
    await this.limit(
      `reset:tenant:${body.orgSlug}:${identifier?.value ?? body.identifier}`,
    );
    if (!identifier) return;
    const org = await this.repos.orgs.findBySlug(body.orgSlug);
    if (!org || !orgAllowsLogin(org)) return;
    const user = await this.repos.users.findByIdentifier(org.id, identifier);
    if (
      !user ||
      user.status !== "ACTIVE" ||
      !user.password_hash ||
      user.persona === "rider"
    ) {
      return;
    }
    await this.createReset(user.id, "tenant", org.id, identifier);
  }

  async forgotPlatform(body: PlatformForgotPasswordBody): Promise<void> {
    const email = normalizeEmail(body.email);
    await this.limit(`reset:platform:${email}`);
    const user = await this.repos.platformUsers.findByEmail(email);
    if (!user || user.status !== "ACTIVE") return;
    await this.createReset(user.id, "platform", null, {
      kind: "email",
      value: email,
    });
  }

  /**
   * Consumes the token (one UPDATE ... WHERE consumed_at IS NULL RETURNING),
   * sets the password, bumps token_version and signs out every session — all
   * in one transaction, so two concurrent uses can't both succeed.
   */
  async reset(body: TokenPasswordBody): Promise<void> {
    this.assertStrong(body.password);
    const passwordHash = await hashPassword(body.password);
    const done = await this.transaction(async (repos) => {
      const reset = await repos.resets.consume(sha256(body.token));
      if (!reset) return false;
      if (reset.audience === "platform") {
        await repos.platformUsers.setPassword(reset.user_id, passwordHash);
      } else {
        // A tenant reset always names its organisation; one that doesn't
        // can't be applied, so the token is refused like an unknown one.
        if (!reset.organization_id) return false;
        await repos.users.setPassword(
          reset.organization_id,
          reset.user_id,
          passwordHash,
        );
      }
      await repos.resets.consumeAllForUser(reset.user_id, reset.audience);
      await repos.sessions.revokeAllForUser(
        reset.user_id,
        reset.audience,
        "password_reset",
      );
      return true;
    });
    if (!done) {
      throw new HttpError(400, MessageKey.AUTH_RESET_TOKEN_INVALID);
    }
  }

  /**
   * Sets the invited user's password, activates them and signs them in. The
   * token names either a tenant user or a platform user (Phase 2 invites
   * platform staff the same way); the session's audience follows. Accepting
   * is the invitee's first sign-in, so it records AUTH_LOGIN (method
   * "invite") in the transaction that activates them.
   */
  async acceptInvite(
    body: TokenPasswordBody,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    this.assertStrong(body.password);
    const tokenHash = sha256(body.token);
    const invited = await this.repos.users.findInvitedByTokenHash(tokenHash);
    if (!invited) {
      return this.acceptPlatformInvite(tokenHash, body.password, client);
    }
    const org = await this.repos.orgs.findById(invited.organization_id);
    if (!orgAllowsLogin(org)) {
      throw new HttpError(403, MessageKey.AUTH_ORG_SUSPENDED);
    }
    const passwordHash = await hashPassword(body.password);
    const user = await this.transaction(async (repos) => {
      const accepted = await repos.users.acceptInvite(
        invited.organization_id,
        tokenHash,
        passwordHash,
      );
      if (accepted) {
        await repos.audit.record({
          orgId: accepted.organization_id,
          actor: { type: "USER", id: accepted.id },
          action: "AUTH_LOGIN",
          entityType: "user",
          entityId: accepted.id,
          data: { method: "invite" },
        });
      }
      return accepted;
    });
    if (!user) {
      throw new HttpError(400, MessageKey.AUTH_INVITE_INVALID);
    }
    return this.sessions.issue(
      {
        userId: user.id,
        audience: "tenant",
        orgId: user.organization_id,
        tokenVersion: user.token_version,
        isParent: user.persona === "rider",
        persona: user.persona,
      },
      client,
    );
  }

  private async acceptPlatformInvite(
    tokenHash: string,
    password: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const invited =
      await this.repos.platformUsers.findInvitedByTokenHash(tokenHash);
    const passwordHash = invited ? await hashPassword(password) : null;
    const user = passwordHash
      ? await this.transaction(async (repos) => {
          const accepted = await repos.platformUsers.acceptInvite(
            tokenHash,
            passwordHash,
          );
          if (accepted) {
            await repos.audit.record({
              orgId: null,
              actor: { type: "PLATFORM_USER", id: accepted.id },
              action: "AUTH_LOGIN",
              entityType: "user",
              entityId: accepted.id,
              data: { method: "invite", audience: "platform" },
            });
          }
          return accepted;
        })
      : undefined;
    if (!user) {
      throw new HttpError(400, MessageKey.AUTH_INVITE_INVALID);
    }
    return this.sessions.issue(
      {
        userId: user.id,
        audience: "platform",
        orgId: null,
        tokenVersion: user.token_version,
        isParent: false,
        persona: null,
      },
      client,
    );
  }
}
