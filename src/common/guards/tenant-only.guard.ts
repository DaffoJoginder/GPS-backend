import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { RbacErrorCodes } from '../constants/error-codes.js';
import { AppError } from '../errors/app.error.js';
import type { AuthenticatedUser } from '../types/authenticated-user.js';

/** Tenant endpoints must never accept a platform-audience token (AUTH acceptance criteria). */
@Injectable()
export class TenantOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();

    if (!req.user || req.user.isPlatform) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }

    return true;
  }
}
