import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { RegisterPushTokenDto } from '../dto/register-push-token.dto.js';
import { NOTIFICATIONS_STORE, type NotificationsStore } from '../persistence/notifications.store.js';

/** NOT-07 — invalid tokens are deleted by the delivery worker. */
@Injectable()
export class PushTokensService {
  constructor(@Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore) {}

  async register(dto: RegisterPushTokenDto, actor: AuthenticatedUser) {
    const row = await this.store.upsertPushToken({
      userId: actor.userId,
      token: dto.token,
      platform: dto.platform,
    });
    return { id: row.id, token: row.token, platform: row.platform };
  }

  async remove(token: string, actor: AuthenticatedUser) {
    await this.store.deleteUserPushToken(token, actor.userId);
    return { ok: true };
  }
}
