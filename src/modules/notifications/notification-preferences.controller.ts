import { Body, Controller, Get, Put } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto.js';
import { NotificationPreferencesService } from './services/notification-preferences.service.js';

/** NOT-09 (P2). */
@Controller('me/notification-preferences')
export class NotificationPreferencesController {
  constructor(private readonly preferences: NotificationPreferencesService) {}

  @Get()
  get(@CurrentUser() actor: AuthenticatedUser) {
    return this.preferences.get(actor);
  }

  @Put()
  update(@Body() dto: UpdateNotificationPreferencesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.preferences.update(dto, actor);
  }
}
