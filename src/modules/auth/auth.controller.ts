import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { LOGIN_RATE_LIMIT_PER_MINUTE } from '../../common/constants/auth.constants.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { AcceptInviteDto, ForgotPasswordDto, ResetPasswordDto } from './dto/password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RequestOtpDto, VerifyOtpDto } from './dto/otp.dto.js';
import { AuthService } from './services/auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** AUTH-01 */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: LOGIN_RATE_LIMIT_PER_MINUTE } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(dto, req, res);
  }

  /** AUTH-03 */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: LOGIN_RATE_LIMIT_PER_MINUTE } })
  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  requestOtp(@Body() dto: RequestOtpDto) {
    return this.auth.requestOtp(dto);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.verifyOtp(dto, req, res);
  }

  /** AUTH-04 — silent refresh, rotates the refresh token. */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.refresh(req, res);
  }

  /** AUTH-05 */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(user, res);
  }

  /** AUTH-06 */
  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  /** AUTH-07 */
  @Public()
  @Post('invite/accept')
  @HttpCode(HttpStatus.OK)
  acceptInvite(
    @Body() dto: AcceptInviteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.acceptInvite(dto, req, res);
  }

  /** Profile + permissions + scope. */
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user);
  }

  /** AUTH-10 (P2) */
  @Get('sessions')
  listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listSessions(user);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeSession(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.auth.revokeSession(user, id);
  }
}
