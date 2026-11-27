import type { NotificationChannel, NotificationEventCode } from '../../../common/constants/notification.constants.js';

export const NOTIFICATIONS_STORE = Symbol('NOTIFICATIONS_STORE');

export type NotificationsStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';

export type NotificationsInboxItem = {
  id: string;
  eventCode: string | null;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
};

export type NotificationsRow = {
  id: string;
  organizationId: string;
  userId: string;
  channel: string;
  title: string;
  body: string;
  status: NotificationsStatus;
  providerMessageId: string | null;
  attempts: number;
  language: string | null;
};

export type NotificationsTemplate = {
  id: string;
  organizationId: string | null;
  eventCode: NotificationEventCode;
  channel: NotificationChannel;
  language: string;
  body: string;
  dltTemplateId: string | null;
  isSystem: boolean;
};

export type NotificationsUser = {
  id: string;
  organizationId: string;
  preferredLanguage: string;
  phone: string | null;
  email: string | null;
};

export type NotificationsOrg = {
  id: string;
  smsCreditsRemaining: number;
};

export type NotificationsPushToken = {
  id: string;
  userId: string;
  token: string;
  platform: string;
};

export type NotificationsCreateInput = {
  organizationId: string;
  userId: string;
  alertId?: string | null;
  eventCode: string;
  channel: string;
  title: string;
  body: string;
  status: NotificationsStatus;
  language: string;
};

export type NotificationsTemplateWrite = {
  organizationId: string | null;
  isSystem: boolean;
  eventCode: NotificationEventCode;
  channel: NotificationChannel;
  language: string;
  body: string;
  dltTemplateId: string | null;
};

export type NotificationsGuardianRow = {
  userId: string;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface NotificationsStore {
  listInbox(
    userId: string,
    unreadOnly: boolean,
    page: number,
    limit: number,
  ): Promise<{ rows: NotificationsInboxItem[]; total: number }>;
  countUnreadInbox(userId: string): Promise<number>;
  findUserNotification(id: string, userId: string): Promise<NotificationsInboxItem | null>;
  markNotificationRead(id: string, readAt: Date): Promise<void>;
  markAllInboxRead(userId: string, readAt: Date): Promise<void>;

  listTemplatesForOrg(organizationId: string): Promise<NotificationsTemplate[]>;
  findOrgTemplate(
    organizationId: string,
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    language: string,
  ): Promise<NotificationsTemplate | null>;
  findOrgTemplateById(id: string, organizationId: string): Promise<NotificationsTemplate | null>;
  createOrgTemplate(input: NotificationsTemplateWrite): Promise<NotificationsTemplate>;
  updateTemplate(
    id: string,
    patch: { body?: string; dltTemplateId?: string | null; language?: string; channel?: NotificationChannel },
  ): Promise<NotificationsTemplate | null>;

  findNotificationById(id: string): Promise<NotificationsRow | null>;
  saveNotificationDelivery(
    id: string,
    patch: {
      status: NotificationsStatus;
      providerMessageId?: string | null;
      attempts?: number;
      channel?: string;
      body?: string;
    },
  ): Promise<void>;
  debitSmsCredit(organizationId: string): Promise<boolean>;

  findOrganization(id: string): Promise<NotificationsOrg | null>;
  findUsersByIds(ids: string[]): Promise<NotificationsUser[]>;
  findUserIdsByRoleNames(organizationId: string, roleNames: string[]): Promise<string[]>;
  findTemplatesForEventChannel(
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    organizationId: string,
  ): Promise<NotificationsTemplate[]>;
  createNotification(input: NotificationsCreateInput): Promise<NotificationsRow>;

  findPushTokensForUser(userId: string): Promise<NotificationsPushToken[]>;
  deletePushTokenById(id: string): Promise<void>;
  findPushTokenByValue(token: string): Promise<NotificationsPushToken | null>;
  upsertPushToken(input: { userId: string; token: string; platform: string }): Promise<NotificationsPushToken>;
  deleteUserPushToken(token: string, userId: string): Promise<void>;

  findNotificationByProviderMessageId(messageId: string): Promise<NotificationsRow | null>;
  updateNotificationStatus(id: string, status: NotificationsStatus): Promise<void>;

  findVehicleRegistration(vehicleId: string): Promise<string | null>;
  findGuardianIdsForStudents(studentIds: string[]): Promise<string[]>;
  findStudentIdsOnRoute(routeId: string, direction: 'PICKUP' | 'DROP'): Promise<string[]>;
  findGuardianRowsForStop(
    routeId: string,
    stopId: string,
    direction: 'PICKUP' | 'DROP',
  ): Promise<NotificationsGuardianRow[]>;

  migrateLegacyEventCodes(): Promise<void>;
  findSystemTemplate(
    eventCode: NotificationEventCode,
    channel: NotificationChannel,
    language: string,
  ): Promise<NotificationsTemplate | null>;
  createSystemTemplate(input: NotificationsTemplateWrite): Promise<void>;
}
