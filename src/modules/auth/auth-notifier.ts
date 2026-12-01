import { getConfig } from "../../config.js";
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

  async sendPasswordReset(to: Identifier, token: string): Promise<void> {
    const url = this.link("/reset-password", token);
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
