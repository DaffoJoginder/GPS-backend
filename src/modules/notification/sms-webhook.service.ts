import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { NotificationRepos } from "./notification.repos.js";
import { smsStatusSchema } from "./notification.validation.js";

/** A signature older or newer than this (vs our clock) is refused: no replays. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Hex HMAC-SHA256 of `<timestamp>.<raw body>` — what the provider signs. */
export function signWebhook(
  secret: string,
  timestamp: string,
  rawBody: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

/**
 * NOT-05: delivery receipts from the SMS provider. The old handler accepted
 * everything when SMS_WEBHOOK_SECRET was unset and compared the secret with
 * `!==`. Now: no secret configured → 503, nothing processed (fails closed);
 * the signature is an HMAC over timestamp + raw body, compared in constant
 * time; a stale timestamp is refused. Statuses only move SENT → DELIVERED /
 * FAILED; unknown message ids are acknowledged and ignored (no oracle).
 */
export class SmsWebhookService {
  constructor(
    private readonly repos: NotificationRepos,
    private readonly secret: string | null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async handle(
    rawBody: string,
    timestamp: string | undefined,
    signature: string | undefined,
  ): Promise<{ updated: boolean }> {
    if (!this.secret) {
      throw new HttpError(503, MessageKey.NOTIFICATION_WEBHOOK_DISABLED);
    }
    const invalid = () =>
      new HttpError(401, MessageKey.NOTIFICATION_WEBHOOK_SIGNATURE_INVALID);
    if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) {
      throw invalid();
    }
    const skew = Math.abs(this.now().getTime() / 1000 - Number(timestamp));
    if (skew > WEBHOOK_TOLERANCE_SECONDS) throw invalid();
    const expected = Buffer.from(
      signWebhook(this.secret, timestamp, rawBody),
      "hex",
    );
    const given = Buffer.from(
      signature
        .replace(/^sha256=/, "")
        .trim()
        .toLowerCase(),
      "hex",
    );
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw invalid();
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, MessageKey.NOTIFICATION_INVALID_REQUEST);
    }
    const parsed = smsStatusSchema.safeParse(payload);
    if (!parsed.success) {
      throw new HttpError(400, MessageKey.NOTIFICATION_INVALID_REQUEST);
    }
    const status = parsed.data.status.toLowerCase();
    const next =
      status === "delivered"
        ? "DELIVERED"
        : status === "failed" ||
            status === "undelivered" ||
            status === "rejected"
          ? "FAILED"
          : null;
    if (!next) return { updated: false };
    return {
      updated: await this.repos.deliveries.applyProviderStatus(
        "SMS",
        parsed.data.messageId,
        next,
      ),
    };
  }
}
