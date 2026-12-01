import type { MailProvider } from "./mail-provider.js";
import { LogMailProvider } from "./providers/log-mail-provider.js";

export function createMailProvider(config: {
  mailProvider: string;
}): MailProvider {
  switch (config.mailProvider) {
    case "log":
      return new LogMailProvider();
    default:
      throw new Error(`Unknown MAIL_PROVIDER: ${config.mailProvider}`);
  }
}
