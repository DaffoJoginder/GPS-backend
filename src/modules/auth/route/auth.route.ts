import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createMailProvider } from "../../../core/mail/index.js";
import {
  createRateLimitMiddleware,
  RateLimiter,
} from "../../../core/rate-limit/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { createSmsProvider } from "../../../core/sms/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import {
  LOGIN_IP_LIMIT,
  OTP_IP_LIMIT,
  REFRESH_IP_LIMIT,
  TOKEN_IP_LIMIT,
} from "../auth.constants.js";
import { createAuthRepos } from "../auth.repos.js";
import {
  forgotPasswordSchema,
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  platformForgotPasswordSchema,
  platformLoginSchema,
  tokenPasswordSchema,
} from "../auth.validation.js";
import { AuthNotifier } from "../auth-notifier.js";
import { createAuthController } from "../controller/index.js";
import { LoginService } from "../login.service.js";
import { OtpService } from "../otp.service.js";
import { PasswordService } from "../password.service.js";
import { ProfileService } from "../profile.service.js";
import { SessionService } from "../session.service.js";
import { TokenService } from "../token.service.js";

/** Everything under /api/auth. `guards` come from api.router (they need the access module's resolver). */
export function createAuthRouter(db: Knex, guards: AuthGuards): Router {
  const config = getConfig();
  const repos = createAuthRepos(db);
  const transaction = createTransactionRunner(db, createAuthRepos);
  const limiter = new RateLimiter(db);
  const notifier = new AuthNotifier(
    createSmsProvider(config),
    createMailProvider(config),
  );
  const sessions = new SessionService(repos, transaction, new TokenService());

  const controller = createAuthController({
    login: new LoginService(repos, sessions, limiter),
    otp: new OtpService(repos, sessions, limiter, notifier),
    passwords: new PasswordService(
      repos,
      transaction,
      sessions,
      limiter,
      notifier,
    ),
    sessions,
    profile: new ProfileService(repos),
  });

  const ipLimit = createRateLimitMiddleware.bind(null, limiter);
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.AUTH_INVALID_REQUEST);

  const router = Router();
  router.post(
    "/login",
    ipLimit("login", LOGIN_IP_LIMIT),
    body(loginSchema),
    controller.login,
  );
  router.post(
    "/platform/login",
    ipLimit("login", LOGIN_IP_LIMIT),
    body(platformLoginSchema),
    controller.platformLogin,
  );
  router.post(
    "/otp/request",
    ipLimit("otp-request", OTP_IP_LIMIT),
    body(otpRequestSchema),
    controller.requestOtp,
  );
  router.post(
    "/otp/verify",
    ipLimit("otp-verify", OTP_IP_LIMIT),
    body(otpVerifySchema),
    controller.verifyOtp,
  );
  router.post(
    "/refresh",
    ipLimit("refresh", REFRESH_IP_LIMIT),
    controller.refresh,
  );
  router.post("/logout", controller.logout);
  router.post(
    "/password/forgot",
    ipLimit("token", TOKEN_IP_LIMIT),
    body(forgotPasswordSchema),
    controller.forgotPassword,
  );
  router.post(
    "/platform/password/forgot",
    ipLimit("token", TOKEN_IP_LIMIT),
    body(platformForgotPasswordSchema),
    controller.platformForgotPassword,
  );
  router.post(
    "/password/reset",
    ipLimit("token", TOKEN_IP_LIMIT),
    body(tokenPasswordSchema),
    controller.resetPassword,
  );
  router.post(
    "/invite/accept",
    ipLimit("token", TOKEN_IP_LIMIT),
    body(tokenPasswordSchema),
    controller.acceptInvite,
  );
  router.get("/me", guards.requireAuth(), controller.me);
  router.get("/sessions", guards.requireAuth(), controller.listSessions);
  router.delete(
    "/sessions/:id",
    guards.requireAuth(),
    controller.revokeSession,
  );
  return router;
}
