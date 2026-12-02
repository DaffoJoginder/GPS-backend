import { randomUUID } from "node:crypto";
import { getLogger } from "../../logger/index.js";
import type {
  SmsProvider,
  SmsSendOptions,
  SmsSendResult,
} from "../sms-provider.js";

/**
 * SMS_PROVIDER=log: sends nothing. The recipient is logged at info; the text
 * (which holds the OTP or link) only at debug, so LOG_LEVEL=info never shows it.
 */
export class LogSmsProvider implements SmsProvider {
  async send(
    phoneNumber: string,
    message: string,
    options: SmsSendOptions = {},
  ): Promise<SmsSendResult> {
    const logger = getLogger();
    const messageId = `log-${randomUUID()}`;
    logger.info(
      { messageId, dltTemplateId: options.dltTemplateId ?? null },
      "[sms:log] message not sent (log provider)",
    );
    logger.debug({ phoneNumber }, `[sms:log] ${message}`);
    return { messageId };
  }
}
