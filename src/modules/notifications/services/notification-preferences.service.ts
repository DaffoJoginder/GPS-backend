import { Injectable, NotImplementedException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { UpdateNotificationPreferencesDto } from '../dto/update-notification-preferences.dto.js';

/** NOT-09 (P2). */
@Injectable()
export class NotificationPreferencesService {
  get(_actor: AuthenticatedUser): Promise<unknown> {
    throw new NotImplementedException('NOT-09');
  }

  update(_dto: UpdateNotificationPreferencesDto, _actor: AuthenticatedUser): Promise<unknown> {
    throw new NotImplementedException('NOT-09');
  }
}
