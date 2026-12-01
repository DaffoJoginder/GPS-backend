import { randomUUID } from "node:crypto";
import { getConfig } from "../../config.js";
import type { Actor, Audience } from "../../core/authorization/index.js";
import { randomToken, sha256 } from "../../core/crypto/index.js";
import { HttpError } from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  orgAllowsLogin,
  type ClientInfo,
  type UserSession,
} from "./auth.model.js";
import type { AuthRepos } from "./auth.repos.js";
import type { TokenService } from "./token.service.js";

/** Who a new session is for. */
export interface SessionSubject {
  userId: string;
  audience: Audience;
  orgId: string | null;
  tokenVersion: number;
  /** Parents (OTP login) get the longer refresh lifetime. */
  isParent: boolean;
  persona: string | null;
}

export interface IssuedSession {
  accessToken: string;
  expiresInSeconds: number;
  refreshToken: string;
  refreshMaxAgeSeconds: number;
  audience: Audience;
  persona: string | null;
}

export interface SessionView {
  id: string;
  current: boolean;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

type RotateOutcome =
  | { kind: "ok"; session: IssuedSession }
  | { kind: "invalid" }
  | { kind: "revokeFamily"; familyId: string; messageKey: MessageKey };

/**
 * Refresh sessions. A refresh token is 256 random bits, stored only as its
 * SHA-256; every refresh rotates it (single UPDATE ... WHERE revoked_at IS
 * NULL RETURNING), and presenting a rotated token again revokes the family.
 */
export class SessionService {
  constructor(
    private readonly repos: AuthRepos,
    private readonly transaction: TransactionRunner<AuthRepos>,
    private readonly tokens: TokenService,
  ) {}

  private refreshTtl(isParent: boolean): number {
    const { auth } = getConfig();
    return isParent
      ? auth.parentRefreshTokenTtlSeconds
      : auth.refreshTokenTtlSeconds;
  }

  private async insertSession(
    repos: AuthRepos,
    subject: SessionSubject,
    client: ClientInfo,
    ids: { id: string; familyId: string },
  ): Promise<IssuedSession> {
    const refreshToken = randomToken();
    const ttl = this.refreshTtl(subject.isParent);
    await repos.sessions.insert({
      id: ids.id,
      user_id: subject.userId,
      audience: subject.audience,
      organization_id: subject.orgId,
      family_id: ids.familyId,
      refresh_token_hash: sha256(refreshToken),
      replaced_by_id: null,
      is_parent: subject.isParent,
      ip: client.ip,
      user_agent: client.userAgent?.slice(0, 512) ?? null,
      expires_at: new Date(Date.now() + ttl * 1000),
      revoked_at: null,
      revoked_reason: null,
      last_used_at: new Date(),
      created_at: new Date(),
    });
    const accessToken = this.tokens.signAccessToken({
      sub: subject.userId,
      aud: subject.audience,
      sid: ids.id,
      tv: subject.tokenVersion,
      org: subject.orgId ?? undefined,
    });
    return {
      accessToken,
      expiresInSeconds: getConfig().auth.accessTokenTtlSeconds,
      refreshToken,
      refreshMaxAgeSeconds: ttl,
      audience: subject.audience,
      persona: subject.persona,
    };
  }

  /** A new session (new family) after a successful login. */
  async issue(
    subject: SessionSubject,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    return this.insertSession(this.repos, subject, client, {
      id: randomUUID(),
      familyId: randomUUID(),
    });
  }

  /** The user behind a session, as they are now; null if they may no longer sign in. */
  private async currentSubject(
    repos: AuthRepos,
    session: UserSession,
  ): Promise<SessionSubject | null> {
    if (session.audience === "platform") {
      const user = await repos.platformUsers.findById(session.user_id);
      if (!user || user.status !== "ACTIVE") return null;
      return {
        userId: user.id,
        audience: "platform",
        orgId: null,
        tokenVersion: user.token_version,
        isParent: false,
        persona: null,
      };
    }
    if (!session.organization_id) return null;
    const user = await repos.users.findById(
      session.organization_id,
      session.user_id,
    );
    const org = await repos.orgs.findById(session.organization_id);
    if (!user || user.status !== "ACTIVE" || !orgAllowsLogin(org)) return null;
    return {
      userId: user.id,
      audience: "tenant",
      orgId: user.organization_id,
      tokenVersion: user.token_version,
      isParent: session.is_parent,
      persona: user.persona,
    };
  }

  async rotate(rawToken: string, client: ClientInfo): Promise<IssuedSession> {
    const tokenHash = sha256(rawToken);
    const outcome = await this.transaction<RotateOutcome>(async (repos) => {
      const nextId = randomUUID();
      const previous = await repos.sessions.claimForRotation(tokenHash, nextId);
      if (!previous) {
        const known = await repos.sessions.findByTokenHash(tokenHash);
        if (known?.revoked_reason !== "rotated" || !known.revoked_at) {
          return { kind: "invalid" };
        }
        // A rotated token again. Moments after its rotation it is most likely
        // a second tab racing the first, so it is only refused; later it means
        // the token was copied, so the whole family is ended.
        const graceMs = getConfig().auth.refreshReuseGraceSeconds * 1000;
        if (Date.now() - known.revoked_at.getTime() < graceMs) {
          return { kind: "invalid" };
        }
        return {
          kind: "revokeFamily",
          familyId: known.family_id,
          messageKey: MessageKey.AUTH_REFRESH_REUSED,
        };
      }
      const subject = await this.currentSubject(repos, previous);
      if (!subject) {
        return {
          kind: "revokeFamily",
          familyId: previous.family_id,
          messageKey: MessageKey.AUTH_REFRESH_INVALID,
        };
      }
      const session = await this.insertSession(repos, subject, client, {
        id: nextId,
        familyId: previous.family_id,
      });
      return { kind: "ok", session };
    });

    if (outcome.kind === "ok") {
      return outcome.session;
    }
    if (outcome.kind === "revokeFamily") {
      const reason =
        outcome.messageKey === MessageKey.AUTH_REFRESH_REUSED
          ? "reuse_detected"
          : "inactive";
      await this.repos.sessions.revokeFamily(outcome.familyId, reason);
      throw new HttpError(401, outcome.messageKey);
    }
    throw new HttpError(401, MessageKey.AUTH_REFRESH_INVALID);
  }

  /** Ends the family of the presented refresh token, whatever state it is in. */
  async logout(rawToken: string): Promise<void> {
    const session = await this.repos.sessions.findByTokenHash(sha256(rawToken));
    if (session) {
      await this.repos.sessions.revokeFamily(session.family_id, "logout");
      await this.repos.audit.record({
        orgId: session.organization_id,
        actor: {
          type: session.audience === "platform" ? "PLATFORM_USER" : "USER",
          id: session.user_id,
        },
        action: "AUTH_LOGOUT",
        entityType: "user",
        entityId: session.user_id,
      });
    }
  }

  async list(actor: Actor): Promise<SessionView[]> {
    const currentFamily = await this.repos.sessions.findFamilyId(
      actor.sessionId,
    );
    const rows = await this.repos.sessions.listLive(
      actor.userId,
      actor.audience,
    );
    return rows.map((row) => ({
      id: row.id,
      current: row.family_id === currentFamily,
      ip: row.ip,
      userAgent: row.user_agent,
      createdAt: row.created_at.toISOString(),
      lastUsedAt: row.last_used_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
    }));
  }

  /** Signs one of the actor's own devices out; 404 for anyone else's session. */
  async revoke(actor: Actor, sessionId: string): Promise<void> {
    const session = await this.repos.sessions.findById(sessionId);
    if (
      !session ||
      session.user_id !== actor.userId ||
      session.audience !== actor.audience ||
      session.revoked_at
    ) {
      throw new HttpError(404, MessageKey.AUTH_SESSION_NOT_FOUND);
    }
    await this.repos.sessions.revokeFamily(session.family_id, "revoked");
  }
}
