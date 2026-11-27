import { Controller, Get } from '@nestjs/common';
import { Public } from '../../../common/decorators/public.decorator.js';
import { HealthService } from './services/health.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Public()
  @Get('live')
  live() {
    return this.health.live();
  }

  @Public()
  @Get('ready')
  ready() {
    return this.health.ready();
  }
}
