import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateNotificationTemplateDto } from './dto/create-notification-template.dto.js';
import { UpdateNotificationTemplateDto } from './dto/update-notification-template.dto.js';
import { NotificationTemplatesService } from './services/notification-templates.service.js';

@UseGuards(TenantOnlyGuard)
@RequirePermissions(TenantPermissions.NOTIFICATION_SETTINGS_MANAGE)
@Controller('notification-templates')
export class NotificationTemplatesController {
  constructor(private readonly templates: NotificationTemplatesService) {}

  @Get()
  list(@CurrentUser() actor: AuthenticatedUser) {
    return this.templates.list(actor);
  }

  @Post()
  create(@Body() dto: CreateNotificationTemplateDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.templates.create(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateNotificationTemplateDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.templates.update(id, dto, actor);
  }
}
