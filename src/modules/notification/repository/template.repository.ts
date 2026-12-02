import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { OutboundChannel, TemplateRow } from "../notification.model.js";

/** System templates (organization_id NULL) plus one organisation's overrides. */
export class TemplatesRepository {
  constructor(private readonly db: Knex) {}

  /** System rows and the organisation's rows; the service merges them. */
  async listFor(orgId: string): Promise<TemplateRow[]> {
    return (await this.db(Tables.NOTIFICATION_TEMPLATES)
      .whereNull("organization_id")
      .orWhere("organization_id", orgId)
      .orderBy(["event_code", "channel", "language"])) as TemplateRow[];
  }

  /** The organisation's override, else the system template; language first, then English. */
  async resolve(
    orgId: string,
    eventCode: string,
    channel: OutboundChannel,
    language: string,
  ): Promise<TemplateRow | undefined> {
    return (await this.db(Tables.NOTIFICATION_TEMPLATES)
      .where({ event_code: eventCode, channel })
      .whereIn("language", [language, "en"])
      .where((q) =>
        q.whereNull("organization_id").orWhere("organization_id", orgId),
      )
      .orderByRaw("(language = ?) DESC, (organization_id IS NOT NULL) DESC", [
        language,
      ])
      .first()) as TemplateRow | undefined;
  }

  /** The organisation's override of exactly this key, else the system template. */
  async effective(
    orgId: string,
    key: { eventCode: string; channel: OutboundChannel; language: string },
  ): Promise<TemplateRow | undefined> {
    return (await this.db(Tables.NOTIFICATION_TEMPLATES)
      .where({
        event_code: key.eventCode,
        channel: key.channel,
        language: key.language,
      })
      .where((q) =>
        q.whereNull("organization_id").orWhere("organization_id", orgId),
      )
      .orderByRaw("(organization_id IS NOT NULL) DESC")
      .first()) as TemplateRow | undefined;
  }

  async systemExists(
    eventCode: string,
    channel: OutboundChannel,
    language: string,
  ): Promise<boolean> {
    return Boolean(
      await this.db(Tables.NOTIFICATION_TEMPLATES)
        .whereNull("organization_id")
        .where({ event_code: eventCode, channel, language })
        .first("id"),
    );
  }

  async upsertOverride(
    orgId: string,
    key: { eventCode: string; channel: OutboundChannel; language: string },
    value: {
      subject: string | null;
      body: string;
      dltTemplateId: string | null;
      userId: string;
    },
  ): Promise<TemplateRow> {
    const result = (await this.db.raw(
      `INSERT INTO ${Tables.NOTIFICATION_TEMPLATES} (organization_id, event_code, channel, language, subject, body, dlt_template_id, updated_by)
       VALUES (:orgId, :eventCode, :channel, :language, :subject, :body, :dltTemplateId, :userId)
       ON CONFLICT (organization_id, event_code, channel, language) WHERE organization_id IS NOT NULL
       DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body,
                     dlt_template_id = EXCLUDED.dlt_template_id,
                     updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING *`,
      { orgId, ...key, ...value },
    )) as { rows: TemplateRow[] };
    return result.rows[0];
  }

  async deleteOverride(
    orgId: string,
    key: { eventCode: string; channel: OutboundChannel; language: string },
  ): Promise<boolean> {
    const deleted = (await this.db(Tables.NOTIFICATION_TEMPLATES)
      .where({
        organization_id: orgId,
        event_code: key.eventCode,
        channel: key.channel,
        language: key.language,
      })
      .del()) as number;
    return deleted > 0;
  }
}
