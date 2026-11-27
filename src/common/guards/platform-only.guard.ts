import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformErrorCodes } from '../constants/error-codes.js';
import { AppError } from '../errors/app.error.js';
import type { AuthenticatedUser } from '../types/authenticated-user.js';

/**
 * Platform endpoints (module 02) run against the app_platform DB role (BYPASSRLS)
 * and must never accept a tenant-audience token, even one that happens to hold a
 * platform.* permission code.
 */
@Injectable()
export class PlatformOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();

    if (!req.user?.isPlatform) {
      throw AppError.forbidden(PlatformErrorCodes.PLATFORM_ONLY, 'Platform access only');
    }

    return true;
  }
}
