import { getLogger } from "../../logger/index.js";
import type {
  PushMessage,
  PushProvider,
  PushSendResult,
} from "../push-provider.js";

/** PUSH_PROVIDER=log: sends nothing; the token count at info, the text and tokens only at debug. */
export class LogPushProvider implements PushProvider {
  async send(message: PushMessage): Promise<PushSendResult> {
    const logger = getLogger();
    logger.info(
      { tokens: message.tokens.length },
      "[push:log] message not sent (log provider)",
    );
    logger.debug(
      { tokens: message.tokens, data: message.data },
      `[push:log] ${message.title}: ${message.body}`,
    );
    return { invalidTokens: [] };
  }
}
