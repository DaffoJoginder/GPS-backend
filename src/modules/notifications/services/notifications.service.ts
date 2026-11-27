import { Inject, Injectable } from '@nestjs/common';
import { CommonErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { ListNotificationsDto } from '../dto/list-notifications.dto.js';
import {
  NOTIFICATIONS_STORE,
  type NotificationsInboxItem,
  type NotificationsStore,
} from '../persistence/notifications.store.js';

/** NOT-06 — in-app notification center. */
@Injectable()
export class NotificationsService {
  constructor(@Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore) {}

  async list(query: ListNotificationsDto, actor: AuthenticatedUser) {
    const { rows, total } = await this.store.listInbox(
      actor.userId,
      query.unreadOnly === 'true',
      query.page,
      query.limit,
    );
    return paginate(
      rows.map((row) => this.toPublic(row)),
      total,
      query,
    );
  }

  async unreadCount(actor: AuthenticatedUser) {
    const total = await this.store.countUnreadInbox(actor.userId);
    return { unread: total };
  }

  async markRead(id: string, actor: AuthenticatedUser) {
    const row = await this.store.findUserNotification(id, actor.userId);
    if (!row) throw AppError.notFound(CommonErrorCodes.NOT_FOUND, 'Notification not found');
    if (!row.readAt) {
      row.readAt = new Date();
      await this.store.markNotificationRead(id, row.readAt);
    }
    return this.toPublic(row);
  }

  async markAllRead(actor: AuthenticatedUser) {
    await this.store.markAllInboxRead(actor.userId, new Date());
    return { ok: true };
  }

  private toPublic(row: NotificationsInboxItem) {
    return {
      id: row.id,
      eventCode: row.eventCode,
      title: row.title,
      body: row.body,
      read: Boolean(row.readAt),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
