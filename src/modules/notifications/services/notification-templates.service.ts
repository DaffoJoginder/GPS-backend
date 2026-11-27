import { Inject, Injectable } from '@nestjs/common';
import { NotificationErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { CreateNotificationTemplateDto } from '../dto/create-notification-template.dto.js';
import type { UpdateNotificationTemplateDto } from '../dto/update-notification-template.dto.js';
import {
  NOTIFICATIONS_STORE,
  type NotificationsStore,
  type NotificationsTemplate,
} from '../persistence/notifications.store.js';
import { assertSmsTemplateHasDltId } from '../utils/dlt-template.util.js';
import { renderTemplate } from '../utils/template-render.util.js';

const PREVIEW_VARS = { vehicle: 'DL1PC1234', minutes: 5, stop: 'Gate 3, Sector 12', type: 'SOS', severity: 'CRITICAL', code: '123456', link: 'https://example.com' };

/** NOT-02 — tenant overrides for system templates. */
@Injectable()
export class NotificationTemplatesService {
  constructor(@Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore) {}

  async list(actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const rows = await this.store.listTemplatesForOrg(orgId);
    return paginate(
      rows.map((row) => this.toPublic(row)),
      rows.length,
      { page: 1, limit: 200 },
    );
  }

  async create(dto: CreateNotificationTemplateDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    assertSmsTemplateHasDltId(dto.channel, dto.dltTemplateId);
    const existing = await this.store.findOrgTemplate(orgId, dto.eventCode, dto.channel, dto.language);
    if (existing) {
      const saved = await this.store.updateTemplate(existing.id, {
        body: dto.body,
        dltTemplateId: dto.dltTemplateId ?? existing.dltTemplateId,
      });
      return this.toPublic(saved ?? { ...existing, body: dto.body, dltTemplateId: dto.dltTemplateId ?? existing.dltTemplateId });
    }
    const row = await this.store.createOrgTemplate({
      organizationId: orgId,
      isSystem: false,
      eventCode: dto.eventCode,
      channel: dto.channel,
      language: dto.language,
      body: dto.body,
      dltTemplateId: dto.dltTemplateId ?? null,
    });
    return this.toPublic(row);
  }

  async update(id: string, dto: UpdateNotificationTemplateDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const row = await this.store.findOrgTemplateById(id, orgId);
    if (!row) throw AppError.notFound(NotificationErrorCodes.TEMPLATE_NOT_FOUND, 'Template not found');
    const body = dto.body !== undefined ? dto.body : row.body;
    const dltTemplateId = dto.dltTemplateId !== undefined ? dto.dltTemplateId : row.dltTemplateId;
    const language = dto.language !== undefined ? dto.language : row.language;
    const channel = dto.channel !== undefined ? dto.channel : row.channel;
    assertSmsTemplateHasDltId(channel, dltTemplateId);
    const saved = await this.store.updateTemplate(id, {
      body: dto.body,
      dltTemplateId: dto.dltTemplateId,
      language: dto.language,
      channel: dto.channel,
    });
    return this.toPublic(saved ?? { ...row, body, dltTemplateId, language, channel });
  }

  private requireOrg(actor: AuthenticatedUser) {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }

  private toPublic(row: NotificationsTemplate) {
    return {
      id: row.id,
      eventCode: row.eventCode,
      channel: row.channel,
      language: row.language,
      body: row.body,
      dltTemplateId: row.dltTemplateId,
      isSystem: row.isSystem,
      preview: renderTemplate(row.body, PREVIEW_VARS),
    };
  }
}
