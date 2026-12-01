import type { CookieOptions, Request, Response } from "express";
import { getConfig } from "../../../config.js";
import { getActor } from "../../../core/authorization/index.js";
import { HttpError, sendSuccess } from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { REFRESH_COOKIE, REFRESH_COOKIE_PATH } from "../auth.constants.js";
import type { ClientInfo } from "../auth.model.js";
import type {
  ForgotPasswordBody,
  LoginBody,
  OtpRequestBody,
  OtpVerifyBody,
  PlatformForgotPasswordBody,
  PlatformLoginBody,
  TokenPasswordBody,
} from "../auth.validation.js";
import type { LoginService } from "../login.service.js";
import type { OtpService } from "../otp.service.js";
import type { PasswordService } from "../password.service.js";
import type { ProfileService } from "../profile.service.js";
import type { IssuedSession, SessionService } from "../session.service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** httpOnly, SameSite=Lax, sent only to /api/auth (refresh, logout); never readable by page scripts. */
function refreshCookieOptions(maxAgeSeconds?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: getConfig().auth.cookieSecure,
    sameSite: "lax",
    path: REFRESH_COOKIE_PATH,
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds * 1000 } : {}),
  };
}

function clientInfo(req: Request): ClientInfo {
  return { ip: req.ip ?? null, userAgent: req.get("user-agent") ?? null };
}

function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[
    REFRESH_COOKIE
  ];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The refresh token goes only into the cookie; the body carries the short-lived access token. */
function sendSession(res: Response, session: IssuedSession): void {
  res.cookie(
    REFRESH_COOKIE,
    session.refreshToken,
    refreshCookieOptions(session.refreshMaxAgeSeconds),
  );
  sendSuccess(res, 200, {
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    audience: session.audience,
    persona: session.persona,
  });
}

export interface AuthControllerDeps {
  login: LoginService;
  otp: OtpService;
  passwords: PasswordService;
  sessions: SessionService;
  profile: ProfileService;
}

export function createAuthController(deps: AuthControllerDeps) {
  return {
    async login(req: Request, res: Response): Promise<void> {
      sendSession(
        res,
        await deps.login.tenantLogin(req.body as LoginBody, clientInfo(req)),
      );
    },

    async platformLogin(req: Request, res: Response): Promise<void> {
      sendSession(
        res,
        await deps.login.platformLogin(
          req.body as PlatformLoginBody,
          clientInfo(req),
        ),
      );
    },

    async requestOtp(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 202, await deps.otp.request(req.body as OtpRequestBody));
    },

    async verifyOtp(req: Request, res: Response): Promise<void> {
      sendSession(
        res,
        await deps.otp.verify(req.body as OtpVerifyBody, clientInfo(req)),
      );
    },

    async refresh(req: Request, res: Response): Promise<void> {
      const token = readRefreshCookie(req);
      if (!token) {
        throw new HttpError(401, MessageKey.AUTH_REFRESH_INVALID);
      }
      try {
        sendSession(res, await deps.sessions.rotate(token, clientInfo(req)));
      } catch (err) {
        if (err instanceof HttpError && err.status === 401) {
          res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
        }
        throw err;
      }
    },

    async logout(req: Request, res: Response): Promise<void> {
      const token = readRefreshCookie(req);
      if (token) {
        await deps.sessions.logout(token);
      }
      res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
      res.status(204).send();
    },

    async forgotPassword(req: Request, res: Response): Promise<void> {
      await deps.passwords.forgotTenant(req.body as ForgotPasswordBody);
      sendSuccess(res, 202, { sent: true });
    },

    async platformForgotPassword(req: Request, res: Response): Promise<void> {
      await deps.passwords.forgotPlatform(
        req.body as PlatformForgotPasswordBody,
      );
      sendSuccess(res, 202, { sent: true });
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      await deps.passwords.reset(req.body as TokenPasswordBody);
      res.status(204).send();
    },

    async acceptInvite(req: Request, res: Response): Promise<void> {
      sendSession(
        res,
        await deps.passwords.acceptInvite(
          req.body as TokenPasswordBody,
          clientInfo(req),
        ),
      );
    },

    async me(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await deps.profile.me(getActor(req)));
    },

    async listSessions(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await deps.sessions.list(getActor(req)));
    },

    async revokeSession(req: Request, res: Response): Promise<void> {
      const id = String(req.params.id);
      if (!UUID.test(id)) {
        throw new HttpError(404, MessageKey.AUTH_SESSION_NOT_FOUND);
      }
      await deps.sessions.revoke(getActor(req), id);
      res.status(204).send();
    },
  };
}
