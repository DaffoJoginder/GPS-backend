import { getConfig } from "../../config.js";
import { getLogger } from "../../core/logger/index.js";
import type { MailProvider } from "../../core/mail/index.js";
import type { SmsProvider } from "../../core/sms/index.js";
import type { Identifier } from "./identifier.js";

/**
 * Outbound auth messages. The texts hold secrets (codes, links), so they only
 * go to the providers, which log them at debug at most — never at info.
 */
export class AuthNotifier {
  constructor(
    private readonly sms: SmsProvider,
    private readonly mail: MailProvider,
  ) {}

  /**
   * Starts a send without waiting for it, for the flows that must answer the
   * same whether or not the account exists (OTP request, forgot password): the
   * response time and status never depend on the provider, and a provider
   * failure is logged instead of reaching the caller. Only the error's name
   * is logged at warn; the error itself (it may hold the recipient) at debug.
   */
  inBackground(kind: string, send: () => Promise<void>): void {
    let pending: Promise<void>;
    try {
      pending = send();
    } catch (err) {
      pending = Promise.reject(err);
    }
    pending.catch((err: unknown) => {
      const logger = getLogger();
      logger.warn(
        { kind, error: err instanceof Error ? err.name : typeof err },
        "auth message delivery failed",
      );
      logger.debug({ kind, err }, "auth message delivery failure detail");
    });
  }

  private link(path: string, token: string): string {
    return `${getConfig().appBaseUrl}${path}?token=${encodeURIComponent(token)}`;
  }

  async sendOtp(
    phone: string,
    code: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.sms.send(
      phone,
      `${code} is your BusTrack sign-in code. It expires in ${Math.round(ttlSeconds / 60)} minutes.`,
    );
  }

  /**
   * `audience` tells the reset page where "Sign in" goes afterwards
   * (`/platform/login` for BusTrack staff); the token alone decides what the
   * reset may change, so the parameter grants nothing.
   */
  async sendPasswordReset(
    to: Identifier,
    token: string,
    audience: "tenant" | "platform" = "tenant",
  ): Promise<void> {
    const url =
      this.link("/reset-password", token) +
      (audience === "platform" ? "&audience=platform" : "");
    if (to.kind === "phone") {
      await this.sms.send(to.value, `Reset your BusTrack password: ${url}`);
      return;
    }
    await this.mail.send({
      to: to.value,
      subject: "Reset your BusTrack password",
      text: `Use this link to choose a new password: ${url}\nIf you did not ask for this, ignore this message.`,
    });
  }

  async sendInvite(
    to: Identifier,
    token: string,
    orgName: string,
  ): Promise<void> {
    const url = this.link("/accept-invite", token);
    if (to.kind === "phone") {
      await this.sms.send(
        to.value,
        `You've been invited to ${orgName} on BusTrack: ${url}`,
      );
      return;
    }
    await this.mail.send({
      to: to.value,
      subject: `You've been invited to ${orgName} on BusTrack`,
      text: `Set your password to join ${orgName}: ${url}`,
    });
  }
}
