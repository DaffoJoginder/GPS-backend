import { randomInt, randomUUID } from "node:crypto";
import { getConfig } from "../../config.js";
import { constantTimeEqual, sha256 } from "../../core/crypto/index.js";
import { HttpError } from "../../core/http/index.js";
import type { RateLimiter } from "../../core/rate-limit/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  OTP_LENGTH,
  OTP_RESEND_LIMIT,
  OTP_SEND_LIMIT,
} from "./auth.constants.js";
import { orgAllowsLogin, type ClientInfo } from "./auth.model.js";
import type { AuthRepos } from "./auth.repos.js";
import type { AuthNotifier } from "./auth-notifier.js";
import type { OtpRequestBody, OtpVerifyBody } from "./auth.validation.js";
import type { IssuedSession, SessionService } from "./session.service.js";

function hashCode(requestId: string, code: string): string {
  return sha256(`${requestId}:${code}`);
}

export interface OtpRequestResult {
  requestId: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/** Parent (rider) sign-in by a one-time SMS code, within one organisation. */
export class OtpService {
  constructor(
    private readonly repos: AuthRepos,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly notifier: AuthNotifier,
  ) {}

  /**
   * Always answers the same way, whether or not the phone belongs to a parent
   * of that organisation: a row (with no user and a code nobody receives) is
   * stored either way, and the per-phone limits apply either way.
   */
  async request(body: OtpRequestBody): Promise<OtpRequestResult> {
    const target = `${body.orgSlug}:${body.phone}`;
    for (const [name, limit] of [
      ["otp-resend", OTP_RESEND_LIMIT],
      ["otp-send", OTP_SEND_LIMIT],
    ] as const) {
      const hit = await this.limiter.hit(`${name}:${target}`, limit);
      if (!hit.allowed) {
        throw new HttpError(429, MessageKey.AUTH_OTP_SEND_LIMIT, {
          retryAfterSeconds: hit.retryAfterSeconds,
        });
      }
    }

    const { otpTtlSeconds } = getConfig().auth;
    const org = await this.repos.orgs.findBySlug(body.orgSlug);
    const user =
      org && orgAllowsLogin(org)
        ? await this.repos.users.findActiveRiderByPhone(org.id, body.phone)
        : undefined;

    const requestId = randomUUID();
    const code = String(randomInt(0, 10 ** OTP_LENGTH)).padStart(
      OTP_LENGTH,
      "0",
    );
    await this.repos.otps.insert({
      request_id: requestId,
      organization_id: org?.id ?? null,
      user_id: user?.id ?? null,
      phone: body.phone,
      code_hash: hashCode(requestId, code),
      attempts: 0,
      expires_at: new Date(Date.now() + otpTtlSeconds * 1000),
      consumed_at: null,
      created_at: new Date(),
    });
    if (user) {
      // Not awaited: an existing parent must not answer slower, or differently
      // when the SMS provider fails, than an unknown phone.
      this.notifier.inBackground("otp", () =>
        this.notifier.sendOtp(body.phone, code, otpTtlSeconds),
      );
    }
    return {
      requestId,
      expiresInSeconds: otpTtlSeconds,
      resendAfterSeconds: OTP_RESEND_LIMIT.windowSeconds,
    };
  }

  async verify(
    body: OtpVerifyBody,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const { otpMaxAttempts } = getConfig().auth;
    const otp = await this.repos.otps.reserveAttempt(
      body.requestId,
      otpMaxAttempts,
    );
    if (!otp) {
      const known = await this.repos.otps.findByRequestId(body.requestId);
      const exhausted =
        known &&
        !known.consumed_at &&
        known.expires_at.getTime() > Date.now() &&
        known.attempts >= otpMaxAttempts;
      throw exhausted
        ? new HttpError(429, MessageKey.AUTH_OTP_ATTEMPTS_EXCEEDED)
        : new HttpError(400, MessageKey.AUTH_OTP_EXPIRED);
    }

    const matches =
      otp.user_id !== null &&
      constantTimeEqual(hashCode(otp.request_id, body.code), otp.code_hash);
    if (!matches) {
      const attemptsLeft = otpMaxAttempts - otp.attempts;
      throw attemptsLeft > 0
        ? new HttpError(400, MessageKey.AUTH_OTP_INVALID, { attemptsLeft })
        : new HttpError(429, MessageKey.AUTH_OTP_ATTEMPTS_EXCEEDED);
    }
    if (!(await this.repos.otps.consume(otp.id))) {
      throw new HttpError(400, MessageKey.AUTH_OTP_EXPIRED);
    }

    // A code is only issued for a known user, so both ids are set here;
    // a row without them is treated like an account that can't sign in.
    const orgId = otp.organization_id;
    const userId = otp.user_id;
    const org = orgId ? await this.repos.orgs.findById(orgId) : undefined;
    const user =
      orgId && userId
        ? await this.repos.users.findById(orgId, userId)
        : undefined;
    if (!user || user.status !== "ACTIVE") {
      throw new HttpError(403, MessageKey.AUTH_ACCOUNT_INACTIVE);
    }
    if (!orgAllowsLogin(org)) {
      throw new HttpError(403, MessageKey.AUTH_ORG_SUSPENDED);
    }
    await this.repos.users.touchLastLogin(user.organization_id, user.id);
    await this.repos.audit.record({
      orgId: user.organization_id,
      actor: { type: "USER", id: user.id },
      action: "AUTH_LOGIN",
      entityType: "user",
      entityId: user.id,
      data: { method: "otp" },
    });
    return this.sessions.issue(
      {
        userId: user.id,
        audience: "tenant",
        orgId: user.organization_id,
        tokenVersion: user.token_version,
        isParent: true,
        persona: user.persona,
      },
      client,
    );
  }
}
