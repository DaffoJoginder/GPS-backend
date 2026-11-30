import { getLogger } from "../../logger/index.js";
import type { MailMessage, MailProvider } from "../mail-provider.js";

/**
 * MAIL_PROVIDER=log: sends nothing. Only the subject is logged at info; the
 * recipient and body (reset/invite links) only at debug.
 */
export class LogMailProvider implements MailProvider {
  async send(message: MailMessage): Promise<void> {
    const logger = getLogger();
    logger.info(`[mail:log] "${message.subject}" not sent (log provider)`);
    logger.debug({ to: message.to }, `[mail:log] ${message.text}`);
  }
}
