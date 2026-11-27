import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import type { NotificationChannel, NotificationEventCode } from '../../../common/constants/notification.constants.js';
import { NotificationEntity } from '../../../database/entities/notification.entity.js';
import { NotificationTemplateEntity } from '../../../database/entities/notification-template.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { UserPushTokenEntity } from '../../../database/entities/user-push-token.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  NotificationsCreateInput,
  NotificationsGuardianRow,
  NotificationsInboxItem,
  NotificationsOrg,
  NotificationsPushToken,
  NotificationsRow,
  NotificationsStore,
  NotificationsTemplate,
  NotificationsTemplateWrite,
  NotificationsUser,
} from './notifications.store.js';

@Injectable()
export class TypeOrmNotificationsStore implements NotificationsStore {
  constructor(
    @InjectRepository(NotificationEntity) private readonly notes: Repository<NotificationEntity>,
    @InjectRepository(NotificationTemplateEntity) private readonly templates: Repository<NotificationTemplateEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(UserPushTokenEntity) private readonly tokens: Repository<UserPushTokenEntity>,
    @InjectRepository(StudentTransportEntity) private readonly transports: Repository<StudentTransportEntity>,
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async listInbox(
    userId: string,
    unreadOnly: boolean,
    page: number,
    limit: number,
  ): Promise<{ rows: NotificationsInboxItem[]; total: number }> {
    const qb = this.notes
      .createQueryBuilder('n')
      .where('n.userId = :userId', { userId })
      .andWhere('n.channel = :channel', { channel: 'IN_APP' });
    if (unreadOnly) qb.andWhere('n.readAt IS NULL');
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('n.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();
    return { rows: rows.map((row) => this.toInbox(row)), total };
  }

  countUnreadInbox(userId: string): Promise<number> {
    return this.notes.count({
      where: { userId, channel: 'IN_APP', readAt: IsNull() },
    });
  }

  async findUserNotification(id: string, userId: string): Promise<NotificationsInboxItem | null> {
    const row = await this.notes.findOneBy({ id, userId });
    return row ? this.toInbox(row) : null;
  }

  async markNotificationRead(id: string, readAt: Date): Promise<void> {
    await this.notes.update(id, { readAt });
  }

  async markAllInboxRead(userId: string, readAt: Date): Promise<void> {
    await this.notes
      .createQueryBuilder()
      .update(NotificationEntity)
      .set({ readAt })
      .where('user_id = :userId', { userId })
      .andWhere('read_at IS NULL')
      .execute();
  }

  async listTemplatesForOrg(organizationId: string): Promise<NotificationsTemplate[]> {
    const rows = await this.templates.find({
      where: [{ organizationId: IsNull() }, { organizationId }],
      order: { eventCode: 'ASC', channel: 'ASC', language: 'ASC' },
    });
    return rows.map((row) => this.toTemplate(row));
  }

  async findOrgTemplate(
    organizationId: string,
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    language: string,
  ): Promise<NotificationsTemplate | null> {
    const row = await this.templates.findOne({
      where: { organizationId, eventCode, channel, language },
    });
    return row ? this.toTemplate(row) : null;
  }

  async findOrgTemplateById(id: string, organizationId: string): Promise<NotificationsTemplate | null> {
    const row = await this.templates.findOneBy({ id, organizationId });
    return row ? this.toTemplate(row) : null;
  }

  async createOrgTemplate(input: NotificationsTemplateWrite): Promise<NotificationsTemplate> {
    const row = await this.templates.save(
      this.templates.create({
        organizationId: input.organizationId,
        isSystem: input.isSystem,
        eventCode: input.eventCode,
        channel: input.channel,
        language: input.language,
        body: input.body,
        dltTemplateId: input.dltTemplateId,
      }),
    );
    return this.toTemplate(row);
  }

  async updateTemplate(
    id: string,
    patch: { body?: string; dltTemplateId?: string | null; language?: string; channel?: NotificationChannel },
  ): Promise<NotificationsTemplate | null> {
    const row = await this.templates.findOneBy({ id });
    if (!row) return null;
    if (patch.body !== undefined) row.body = patch.body;
    if (patch.dltTemplateId !== undefined) row.dltTemplateId = patch.dltTemplateId;
    if (patch.language !== undefined) row.language = patch.language;
    if (patch.channel !== undefined) row.channel = patch.channel;
    await this.templates.save(row);
    return this.toTemplate(row);
  }

  async findNotificationById(id: string): Promise<NotificationsRow | null> {
    const row = await this.notes.findOneBy({ id });
    return row ? this.toRow(row) : null;
  }

  async saveNotificationDelivery(
    id: string,
    patch: {
      status: NotificationsRow['status'];
      providerMessageId?: string | null;
      attempts?: number;
      channel?: string;
      body?: string;
    },
  ): Promise<void> {
    const row = await this.notes.findOneBy({ id });
    if (!row) return;
    row.status = patch.status;
    if (patch.providerMessageId !== undefined) row.providerMessageId = patch.providerMessageId;
    if (patch.attempts !== undefined) row.attempts = patch.attempts;
    if (patch.channel !== undefined) row.channel = patch.channel;
    if (patch.body !== undefined) row.body = patch.body;
    await this.notes.save(row);
  }

  async debitSmsCredit(organizationId: string): Promise<boolean> {
    const result: { sms_credits_remaining: number }[] = await this.orgs.query(
      `UPDATE organizations
          SET sms_credits_remaining = sms_credits_remaining - 1
        WHERE id = $1 AND sms_credits_remaining >= 1
        RETURNING sms_credits_remaining`,
      [organizationId],
    );
    return result.length > 0;
  }

  async findOrganization(id: string): Promise<NotificationsOrg | null> {
    const row = await this.orgs.findOneBy({ id });
    return row ? { id: row.id, smsCreditsRemaining: row.smsCreditsRemaining } : null;
  }

  async findUsersByIds(ids: string[]): Promise<NotificationsUser[]> {
    if (!ids.length) return [];
    const rows = await this.users.find({ where: { id: In(ids) } });
    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      preferredLanguage: row.preferredLanguage,
      phone: row.phone,
      email: row.email,
    }));
  }

  async findUserIdsByRoleNames(organizationId: string, roleNames: string[]): Promise<string[]> {
    const rows = await this.userRoles.find({ relations: ['user', 'role'] });
    return [
      ...new Set(
        rows
          .filter((row) => row.user?.organizationId === organizationId && roleNames.includes(row.role?.name))
          .map((row) => row.userId),
      ),
    ];
  }

  async findTemplatesForEventChannel(
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    organizationId: string,
  ): Promise<NotificationsTemplate[]> {
    const rows = await this.templates.find({
      where: [
        { eventCode, channel, organizationId: IsNull() },
        { eventCode, channel, organizationId },
      ],
    });
    return rows.map((row) => this.toTemplate(row));
  }

  async createNotification(input: NotificationsCreateInput): Promise<NotificationsRow> {
    const row = await this.notes.save(
      this.notes.create({
        organizationId: input.organizationId,
        userId: input.userId,
        alertId: input.alertId ?? null,
        eventCode: input.eventCode,
        channel: input.channel,
        title: input.title,
        body: input.body,
        status: input.status,
        language: input.language,
      }),
    );
    return this.toRow(row);
  }

  async findPushTokensForUser(userId: string): Promise<NotificationsPushToken[]> {
    const rows = await this.tokens.find({ where: { userId } });
    return rows.map((row) => this.toToken(row));
  }

  async deletePushTokenById(id: string): Promise<void> {
    await this.tokens.delete({ id });
  }

  async findPushTokenByValue(token: string): Promise<NotificationsPushToken | null> {
    const row = await this.tokens.findOneBy({ token });
    return row ? this.toToken(row) : null;
  }

  async upsertPushToken(input: {
    userId: string;
    token: string;
    platform: string;
  }): Promise<NotificationsPushToken> {
    const existing = await this.tokens.findOneBy({ token: input.token });
    if (existing) {
      existing.userId = input.userId;
      existing.platform = input.platform as UserPushTokenEntity['platform'];
      await this.tokens.save(existing);
      return this.toToken(existing);
    }
    const row = await this.tokens.save(
      this.tokens.create({ userId: input.userId, token: input.token, platform: input.platform as UserPushTokenEntity['platform'] }),
    );
    return this.toToken(row);
  }

  async deleteUserPushToken(token: string, userId: string): Promise<void> {
    await this.tokens.delete({ token, userId });
  }

  async findNotificationByProviderMessageId(messageId: string): Promise<NotificationsRow | null> {
    const row = await this.notes.findOneBy({ providerMessageId: messageId });
    return row ? this.toRow(row) : null;
  }

  async updateNotificationStatus(id: string, status: NotificationsRow['status']): Promise<void> {
    await this.notes.update(id, { status });
  }

  async findVehicleRegistration(vehicleId: string): Promise<string | null> {
    const row = await this.vehicles.findOneBy({ id: vehicleId });
    return row?.registrationNumber ?? null;
  }

  async findGuardianIdsForStudents(studentIds: string[]): Promise<string[]> {
    if (!studentIds.length) return [];
    const links = await this.guardians.find({ where: { studentId: In(studentIds), receivesAlerts: true } });
    return [...new Set(links.map((link) => link.userId))];
  }

  async findStudentIdsOnRoute(routeId: string, direction: 'PICKUP' | 'DROP'): Promise<string[]> {
    const assignments = await this.transports.find({
      where: direction === 'PICKUP' ? { pickupRouteId: routeId } : { dropRouteId: routeId },
    });
    return assignments.map((row) => row.studentId);
  }

  async findGuardianRowsForStop(
    routeId: string,
    stopId: string,
    direction: 'PICKUP' | 'DROP',
  ): Promise<NotificationsGuardianRow[]> {
    const assignments = await this.transports.find({
      where:
        direction === 'PICKUP'
          ? { pickupRouteId: routeId, pickupStopId: stopId }
          : { dropRouteId: routeId, dropStopId: stopId },
    });
    const studentIds = assignments.map((row) => row.studentId);
    if (!studentIds.length) return [];
    const links = await this.guardians.find({ where: { studentId: In(studentIds), receivesAlerts: true } });
    return links.map((link) => ({ userId: link.userId }));
  }

  async migrateLegacyEventCodes(): Promise<void> {
    await this.dataSource.query(
      `UPDATE notification_templates SET event_code = 'VEHICLE_NEAR_STOP' WHERE event_code = 'BUS_NEAR_STOP'`,
    );
    await this.dataSource.query(
      `UPDATE notification_templates SET event_code = 'VEHICLE_AT_STOP' WHERE event_code = 'BUS_AT_STOP'`,
    );
    await this.dataSource.query(
      `UPDATE notifications SET event_code = 'VEHICLE_NEAR_STOP' WHERE event_code = 'BUS_NEAR_STOP'`,
    );
    await this.dataSource.query(
      `UPDATE notifications SET event_code = 'VEHICLE_AT_STOP' WHERE event_code = 'BUS_AT_STOP'`,
    );
    await this.dataSource.query(`
      UPDATE notification_preferences
      SET events = replace(replace(events::text, 'BUS_NEAR_STOP', 'VEHICLE_NEAR_STOP'), 'BUS_AT_STOP', 'VEHICLE_AT_STOP')::jsonb
      WHERE events::text LIKE '%BUS_%STOP%'
    `);
  }

  async findSystemTemplate(
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    language: string,
  ): Promise<NotificationsTemplate | null> {
    const row = await this.templates.findOne({
      where: { eventCode, channel, language, organizationId: IsNull() },
    });
    return row ? this.toTemplate(row) : null;
  }

  async createSystemTemplate(input: NotificationsTemplateWrite): Promise<void> {
    await this.templates.save(
      this.templates.create({
        organizationId: input.organizationId,
        isSystem: input.isSystem,
        eventCode: input.eventCode,
        channel: input.channel,
        language: input.language,
        body: input.body,
        dltTemplateId: input.dltTemplateId,
      }),
    );
  }

  private toInbox(row: NotificationEntity): NotificationsInboxItem {
    return {
      id: row.id,
      eventCode: row.eventCode,
      title: row.title,
      body: row.body,
      readAt: row.readAt,
      createdAt: row.createdAt,
    };
  }

  private toRow(row: NotificationEntity): NotificationsRow {
    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      channel: row.channel,
      title: row.title,
      body: row.body,
      status: row.status,
      providerMessageId: row.providerMessageId,
      attempts: row.attempts,
      language: row.language,
    };
  }

  private toTemplate(row: NotificationTemplateEntity): NotificationsTemplate {
    return {
      id: row.id,
      organizationId: row.organizationId,
      eventCode: row.eventCode,
      channel: row.channel,
      language: row.language,
      body: row.body,
      dltTemplateId: row.dltTemplateId,
      isSystem: row.isSystem,
    };
  }

  private toToken(row: UserPushTokenEntity): NotificationsPushToken {
    return {
      id: row.id,
      userId: row.userId,
      token: row.token,
      platform: row.platform,
    };
  }
}
