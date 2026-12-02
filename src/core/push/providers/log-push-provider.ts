import { getLogger } from "../../logger/index.js";
import type {
  PushMessage,
  PushProvider,
  PushSendResult,
} from "../push-provider.js";

/**
 * Stand-in for an unconfigured channel (PUSH_PROVIDER=log, or no VAPID keys
 * / FCM account for that platform): sends nothing and reports every target
 * accepted, like the log SMS provider. The count at info; the text and
 * tokens only at debug.
 */
export class LogPushProvider implements PushProvider {
  async send(message: PushMessage): Promise<PushSendResult> {
    const logger = getLogger();
    logger.info(
      { tokens: message.targets.length },
      "[push:log] message not sent (log provider)",
    );
    logger.debug(
      { tokens: message.targets.map((t) => t.token), data: message.data },
      `[push:log] ${message.title}: ${message.body}`,
    );
    return { accepted: message.targets.length, invalidTokens: [] };
  }
}
