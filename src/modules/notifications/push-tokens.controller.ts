import { Body, Controller, Delete, Post } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { RegisterPushTokenDto } from './dto/register-push-token.dto.js';
import { RemovePushTokenDto } from './dto/remove-push-token.dto.js';
import { PushTokensService } from './services/push-tokens.service.js';

@Controller('push-tokens')
export class PushTokensController {
  constructor(private readonly pushTokens: PushTokensService) {}

  @Post()
  register(@Body() dto: RegisterPushTokenDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pushTokens.register(dto, actor);
  }

  @Delete()
  remove(@Body() dto: RemovePushTokenDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.pushTokens.remove(dto.token, actor);
  }
}
