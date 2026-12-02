import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { eventDefinition } from "./notification-events.js";
import type { OutboundChannel, TemplateRow } from "./notification.model.js";
import type { NotificationRepos } from "./notification.repos.js";
import type { TemplateInput } from "./notification.validation.js";
import { unknownPlaceholders } from "./template-render.js";

export interface TemplateView {
  eventCode: string;
  channel: OutboundChannel;
  language: string;
  subject: string | null;
  body: string;
  variables: string[];
  custom: boolean;
  /** India DLT template id of an SMS template; always null for email and push. */
  dltTemplateId: string | null;
}

export interface TemplateKey {
  eventCode: string;
  channel: OutboundChannel;
  language: string;
}

const LANGUAGE = /^[a-z]{2}(-[A-Z]{2})?$/;

/** SMS/email/push bodies: system templates an organisation may override (org-wide setting). */
export class TemplateService {
  constructor(private readonly repos: NotificationRepos) {}

  async list(orgId: string): Promise<TemplateView[]> {
    const rows = await this.repos.templates.listFor(orgId);
    const merged = new Map<string, TemplateRow>();
    for (const row of rows) {
      const key = `${row.event_code}|${row.channel}|${row.language}`;
      const current = merged.get(key);
      if (!current || row.organization_id) merged.set(key, row);
    }
    return [...merged.values()].map(toView);
  }

  async put(
    orgId: string,
    userId: string,
    key: TemplateKey,
    input: TemplateInput,
  ): Promise<TemplateView> {
    const event = this.check(key);
    if (
      !(await this.repos.templates.systemExists(
        key.eventCode,
        key.channel,
        key.language,
      ))
    ) {
      throw new HttpError(404, MessageKey.NOTIFICATION_TEMPLATE_NOT_FOUND);
    }
    if (input.dltTemplateId && key.channel !== "SMS") {
      throw new HttpError(400, MessageKey.NOTIFICATION_TEMPLATE_INVALID, {
        field: "dltTemplateId",
      });
    }
    const unknown = unknownPlaceholders(
      `${input.subject ?? ""} ${input.body}`,
      event.variables,
    );
    if (unknown.length > 0) {
      throw new HttpError(400, MessageKey.NOTIFICATION_TEMPLATE_INVALID, {
        unknown,
      });
    }
    // Not sent: keep the id the template has now (the override's, else the system one's).
    const dltTemplateId =
      key.channel !== "SMS"
        ? null
        : input.dltTemplateId !== undefined
          ? input.dltTemplateId
          : ((await this.repos.templates.effective(orgId, key))
              ?.dlt_template_id ?? null);
    const row = await this.repos.templates.upsertOverride(orgId, key, {
      subject: key.channel === "SMS" ? null : (input.subject ?? null),
      body: input.body,
      dltTemplateId,
      userId,
    });
    return toView(row);
  }

  async revert(orgId: string, key: TemplateKey): Promise<void> {
    this.check(key);
    if (!(await this.repos.templates.deleteOverride(orgId, key))) {
      throw new HttpError(404, MessageKey.NOTIFICATION_TEMPLATE_NOT_FOUND);
    }
  }

  private check(key: TemplateKey) {
    const event = eventDefinition(key.eventCode);
    if (
      !event ||
      !["SMS", "EMAIL", "PUSH"].includes(key.channel) ||
      !LANGUAGE.test(key.language)
    ) {
      throw new HttpError(404, MessageKey.NOTIFICATION_TEMPLATE_NOT_FOUND);
    }
    return event;
  }
}

function toView(row: TemplateRow): TemplateView {
  return {
    eventCode: row.event_code,
    channel: row.channel,
    language: row.language,
    subject: row.subject,
    body: row.body,
    variables: eventDefinition(row.event_code)?.variables ?? [],
    custom: row.organization_id !== null,
    dltTemplateId: row.dlt_template_id ?? null,
  };
}
