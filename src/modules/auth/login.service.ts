import { burnPasswordCheck, verifyPassword } from "../../core/crypto/index.js";
import { HttpError } from "../../core/http/index.js";
import type { RateLimiter } from "../../core/rate-limit/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { LOGIN_LOCKOUT } from "./auth.constants.js";
import { orgAllowsLogin, type ClientInfo } from "./auth.model.js";
import type { AuthRepos } from "./auth.repos.js";
import { normalizeEmail, parseIdentifier } from "./identifier.js";
import type { IssuedSession, SessionService } from "./session.service.js";
import type { LoginBody, PlatformLoginBody } from "./auth.validation.js";

/**
 * Password login. Accounts are looked up only inside the organisation named
 * by the slug (emails and phones are unique per org, not globally). Every
 * failure before the password is proven looks the same — one 401, same
 * timing — so the endpoint can't be used to discover accounts; status
 * problems (inactive user, suspended org) are only reported to someone who
 * knows the password.
 */
export class LoginService {
  constructor(
    private readonly repos: AuthRepos,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
  ) {}

  private async assertNotLocked(bucket: string): Promise<void> {
    const seconds = await this.limiter.lockedFor(bucket);
    if (seconds > 0) {
      throw new HttpError(423, MessageKey.AUTH_ACCOUNT_LOCKED, {
        retryAfterSeconds: seconds,
      });
    }
  }

  private async fail(bucket: string): Promise<never> {
    await this.limiter.recordFailure(bucket, LOGIN_LOCKOUT);
    throw new HttpError(401, MessageKey.AUTH_INVALID_CREDENTIALS);
  }

  async tenantLogin(
    body: LoginBody,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const identifier = parseIdentifier(body.identifier);
    const bucket = `login:tenant:${body.orgSlug}:${identifier?.value ?? body.identifier}`;
    await this.assertNotLocked(bucket);

    const org = await this.repos.orgs.findBySlug(body.orgSlug);
    const user =
      org && identifier
        ? await this.repos.users.findByIdentifier(org.id, identifier)
        : undefined;

    // Parents (persona rider) sign in by OTP only; invited users have no password yet.
    const passwordHash =
      user && user.persona !== "rider" && user.status !== "INVITED"
        ? user.password_hash
        : null;
    if (!org || !user || !passwordHash) {
      await burnPasswordCheck(body.password);
      return this.fail(bucket);
    }
    if (!(await verifyPassword(passwordHash, body.password))) {
      // Only failures against a real account are recorded (an unknown
      // identifier names nobody, and storing it would keep typos/PII).
      await this.repos.audit.record({
        orgId: org.id,
        actor: { type: "USER", id: user.id },
        action: "AUTH_LOGIN_FAILED",
        entityType: "user",
        entityId: user.id,
        data: { method: "password" },
      });
      return this.fail(bucket);
    }

    await this.limiter.reset(bucket);
    if (user.status !== "ACTIVE") {
      throw new HttpError(403, MessageKey.AUTH_ACCOUNT_INACTIVE);
    }
    if (!orgAllowsLogin(org)) {
      throw new HttpError(403, MessageKey.AUTH_ORG_SUSPENDED);
    }
    await this.repos.users.touchLastLogin(org.id, user.id);
    await this.repos.audit.record({
      orgId: org.id,
      actor: { type: "USER", id: user.id },
      action: "AUTH_LOGIN",
      entityType: "user",
      entityId: user.id,
      data: { method: "password" },
    });
    return this.sessions.issue(
      {
        userId: user.id,
        audience: "tenant",
        orgId: org.id,
        tokenVersion: user.token_version,
        isParent: false,
        persona: user.persona,
      },
      client,
    );
  }

  async platformLogin(
    body: PlatformLoginBody,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const email = normalizeEmail(body.email);
    const bucket = `login:platform:${email}`;
    await this.assertNotLocked(bucket);

    const user = await this.repos.platformUsers.findByEmail(email);
    // Invited platform users have no password until they accept the invite.
    if (!user?.password_hash || user.status === "INVITED") {
      await burnPasswordCheck(body.password);
      return this.fail(bucket);
    }
    if (!(await verifyPassword(user.password_hash, body.password))) {
      await this.repos.audit.record({
        orgId: null,
        actor: { type: "PLATFORM_USER", id: user.id },
        action: "AUTH_LOGIN_FAILED",
        entityType: "user",
        entityId: user.id,
        data: { method: "password", audience: "platform" },
      });
      return this.fail(bucket);
    }

    await this.limiter.reset(bucket);
    if (user.status !== "ACTIVE") {
      throw new HttpError(403, MessageKey.AUTH_ACCOUNT_INACTIVE);
    }
    await this.repos.platformUsers.touchLastLogin(user.id);
    await this.repos.audit.record({
      orgId: null,
      actor: { type: "PLATFORM_USER", id: user.id },
      action: "AUTH_LOGIN",
      entityType: "user",
      entityId: user.id,
      data: { method: "password", audience: "platform" },
    });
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
