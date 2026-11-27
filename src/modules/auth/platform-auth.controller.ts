import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { LOGIN_RATE_LIMIT_PER_MINUTE } from '../../common/constants/auth.constants.js';
import { LoginDto } from './dto/login.dto.js';
import { AuthService } from './services/auth.service.js';

/** AUTH-02 — separate flow; issues tokens with aud=platform. */
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: LOGIN_RATE_LIMIT_PER_MINUTE } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.platformLogin(dto, req, res);
  }
}
