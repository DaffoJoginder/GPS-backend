import {
  HttpError,
  toListResult,
  type ListResult,
} from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  toNotificationView,
  type NotificationView,
  type PushPlatform,
} from "./notification.model.js";
import type { NotificationRepos } from "./notification.repos.js";

/** A user's own inbox and push registrations: every call is scoped to (org, user). */
export class InboxService {
  constructor(private readonly repos: NotificationRepos) {}

  async list(
    orgId: string,
    userId: string,
    query: { unreadOnly: boolean; page: number; pageSize: number },
  ): Promise<ListResult<NotificationView>> {
    const { data, total } = await this.repos.notifications.listForUser(
      orgId,
      userId,
      query,
    );
    return toListResult(
      data.map(toNotificationView),
      total,
      query.page,
      query.pageSize,
    );
  }

  async unreadCount(orgId: string, userId: string) {
    return { count: await this.repos.notifications.unreadCount(orgId, userId) };
  }

  async markRead(
    orgId: string,
    userId: string,
    id: string,
  ): Promise<NotificationView> {
    const row = await this.repos.notifications.markRead(orgId, userId, id);
    if (!row) throw new HttpError(404, MessageKey.NOTIFICATION_NOT_FOUND);
    return toNotificationView(row);
  }

  async markAllRead(orgId: string, userId: string) {
    return {
      updated: await this.repos.notifications.markAllRead(orgId, userId),
    };
  }

  async registerPushToken(
    orgId: string,
    userId: string,
    token: string,
    platform: PushPlatform,
    keys: { p256dh: string; auth: string } | null = null,
  ): Promise<void> {
    await this.repos.pushTokens.register(
      orgId,
      userId,
      token,
      platform,
      platform === "web" ? keys : null,
    );
  }

  async removePushToken(orgId: string, userId: string, token: string) {
    await this.repos.pushTokens.remove(orgId, userId, token);
  }
}
