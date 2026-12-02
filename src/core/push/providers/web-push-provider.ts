import webpush, { type PushSubscription, type RequestOptions } from "web-push";
import { getLogger } from "../../logger/index.js";
import type {
  PushMessage,
  PushProvider,
  PushSendResult,
} from "../push-provider.js";
import { pushPayload } from "../push-provider.js";

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** The web-push library call; tests pass a fake. */
export type WebPushSender = (
  subscription: PushSubscription,
  payload: string,
  options: RequestOptions,
) => Promise<unknown>;

const TTL_SECONDS = 60 * 60;

function statusOf(error: unknown): number | null {
  const code = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof code === "number" ? code : null;
}

/**
 * Web Push (RFC 8030 + VAPID) to browser subscriptions. 404/410 from the
 * push service mean the subscription is gone: reported as invalid so the
 * caller forgets it. Endpoints and keys are never logged above debug.
 */
export class WebPushProvider implements PushProvider {
  constructor(
    private readonly vapid: VapidKeys,
    private readonly sender: WebPushSender = (s, p, o) =>
      webpush.sendNotification(s, p, o),
  ) {}

  async send(message: PushMessage): Promise<PushSendResult> {
    const payload = JSON.stringify(pushPayload(message));
    const result: PushSendResult = { accepted: 0, invalidTokens: [] };
    const logger = getLogger();
    await Promise.all(
      message.targets.map(async (target) => {
        if (!target.keys) {
          result.invalidTokens.push(target.token);
          return;
        }
        try {
          await this.sender(
            { endpoint: target.token, keys: target.keys },
            payload,
            {
              TTL: TTL_SECONDS,
              urgency: "high",
              vapidDetails: {
                subject: this.vapid.subject,
                publicKey: this.vapid.publicKey,
                privateKey: this.vapid.privateKey,
              },
            },
          );
          result.accepted += 1;
        } catch (error) {
          const status = statusOf(error);
          if (status === 404 || status === 410) {
            result.invalidTokens.push(target.token);
            return;
          }
          logger.warn(
            { status, error: error instanceof Error ? error.name : "Error" },
            "[push:web] push service refused the message",
          );
        }
      }),
    );
    return result;
  }
}
