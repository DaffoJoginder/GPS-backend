import type { Logger } from "pino";
import type { MailProvider } from "../../core/mail/index.js";
import type { PushProvider } from "../../core/push/index.js";
import type { SmsProvider } from "../../core/sms/index.js";
import type { DeliveryRow } from "./notification.model.js";
import type { NotificationRepos } from "./notification.repos.js";
import {
  alertTypeLabel,
  formatTime,
  renderTemplate,
} from "./template-render.js";

const LEASE_SECONDS = 120;

/** No push provider accepted the message for any of the user's devices (retried). */
class PushNotAcceptedError extends Error {
  override name = "PushNotAccepted";
}

/**
 * The in-app link a push opens: parents (persona rider) land on their
 * portal; staff on the alert, else their inbox.
 */
export function pushUrl(persona: string, alertId: string | null): string {
  if (persona === "rider") return "/parent";
  return alertId
    ? `/alerts?id=${encodeURIComponent(alertId)}`
    : "/notifications";
}

/** 30 s, 60 s, 120 s, … capped at one hour (attempt is 1-based). */
export function backoffSeconds(attempt: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempt - 1), 3600);
}

export interface DeliveryProviders {
  sms: SmsProvider;
  mail: MailProvider;
  push: PushProvider;
}

export interface DeliveryStats {
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
}

/**
 * Sends the outbox: claims due rows (SKIP LOCKED, so any number of worker
 * replicas share it), renders the template server-side in the recipient's
 * language and sends through the core provider. Success → SENT with the
 * provider's message id; an error → retried with backoff until
 * max_attempts, then FAILED. A recipient who is gone or unreachable →
 * SKIPPED. Logs carry ids and error classes only, never phone numbers,
 * addresses or message text (providers log text at debug).
 */
export class DeliveryWorker {
  readonly stats: DeliveryStats = {
    sent: 0,
    retried: 0,
    failed: 0,
    skipped: 0,
  };
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<number> | null = null;

  constructor(
    private readonly repos: NotificationRepos,
    private readonly providers: DeliveryProviders,
    private readonly logger: Logger,
    private readonly options: { intervalMs: number; batchSize: number },
  ) {}

  start(): void {
    this.timer = setInterval(() => {
      if (this.running) return; // one poll at a time per process
      this.running = this.runOnce()
        .catch((err: unknown) => {
          this.logger.warn({ err }, "notification delivery poll failed");
          return 0;
        })
        .finally(() => {
          this.running = null;
        });
    }, this.options.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  /** Claims and sends one batch; returns how many were claimed. */
  async runOnce(): Promise<number> {
    const rows = await this.repos.deliveries.claim(
      this.options.batchSize,
      LEASE_SECONDS,
    );
    for (const row of rows) await this.deliver(row);
    return rows.length;
  }

  private async deliver(row: DeliveryRow): Promise<void> {
    try {
      const user = await this.repos.context.recipient(
        row.organization_id,
        row.user_id,
      );
      if (!user) return this.skip(row, "recipient.inactive");
      const template = await this.repos.templates.resolve(
        row.organization_id,
        row.event_code,
        row.channel,
        row.language,
      );
      if (!template) return this.skip(row, "template.missing");
      const p = row.params;
      const vars = {
        type: alertTypeLabel(String(p.alertType ?? ""), row.language),
        severity: p.severity as string | undefined,
        vehicle: p.registrationNumber as string | undefined,
        site: p.siteName as string | undefined,
        route: p.routeCode as string | undefined,
        time: formatTime(p.triggeredAt as string, user.timezone, row.language),
      };
      const body = renderTemplate(template.body, vars);
      const subject = template.subject
        ? renderTemplate(template.subject, vars)
        : "";
      let messageId: string | null = null;
      switch (row.channel) {
        case "SMS":
          if (!user.phone) return this.skip(row, "recipient.noPhone");
          messageId = (
            await this.providers.sms.send(user.phone, body, {
              dltTemplateId: template.dlt_template_id ?? null,
            })
          ).messageId;
          break;
        case "EMAIL":
          if (!user.email) return this.skip(row, "recipient.noEmail");
          await this.providers.mail.send({
            to: user.email,
            subject,
            text: body,
          });
          break;
        case "PUSH": {
          const targets = await this.repos.pushTokens.targetsOf(
            row.organization_id,
            row.user_id,
          );
          if (targets.length === 0) return this.skip(row, "recipient.noPush");
          const notificationId = await this.repos.notifications.idByDedupeKey(
            row.organization_id,
            row.user_id,
            row.dedupe_key,
          );
          const result = await this.providers.push.send({
            targets,
            title: subject,
            body,
            data: {
              url: pushUrl(user.persona, row.alert_id),
              ...(notificationId ? { notificationId } : {}),
              ...(row.alert_id ? { alertId: row.alert_id } : {}),
            },
          });
          await this.repos.pushTokens.forget(result.invalidTokens);
          // SENT only when a provider took it for at least one device.
          if (result.accepted === 0) {
            const gone = new Set(result.invalidTokens);
            if (targets.every((t) => gone.has(t.token))) {
              return this.skip(row, "recipient.noPush");
            }
            throw new PushNotAcceptedError();
          }
          break;
        }
      }
      await this.repos.deliveries.markSent(row.id, messageId);
      this.stats.sent += 1;
      this.logger.info(
        { deliveryId: row.id, channel: row.channel, attempt: row.attempts },
        "notification delivered to provider",
      );
    } catch (err) {
      const error = err instanceof Error ? err.name : "Error";
      const final = await this.repos.deliveries.markFailed(
        row,
        `provider.${error}`,
        backoffSeconds(row.attempts),
      );
      if (final) this.stats.failed += 1;
      else this.stats.retried += 1;
      this.logger.warn(
        {
          deliveryId: row.id,
          channel: row.channel,
          attempt: row.attempts,
          final,
          error,
        },
        "notification delivery failed",
      );
    }
  }

  private async skip(row: DeliveryRow, reason: string): Promise<void> {
    await this.repos.deliveries.markSkipped(row.id, reason);
    this.stats.skipped += 1;
  }
}
