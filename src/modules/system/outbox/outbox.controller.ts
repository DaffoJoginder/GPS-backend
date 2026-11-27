import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../../common/constants/permissions.js';
import { OutboxService } from './services/outbox.service.js';

@UseGuards(PlatformOnlyGuard)
@RequirePermissions(PlatformPermissions.DASHBOARD_VIEW)
@Controller('platform/system')
export class OutboxController {
  constructor(private readonly outbox: OutboxService) {}

  @Get('outbox')
  stats() {
    return this.outbox.stats();
  }
}
