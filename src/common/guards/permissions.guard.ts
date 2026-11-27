import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { CommonErrorCodes, PlatformErrorCodes, RbacErrorCodes } from '../constants/error-codes.js';
import { AppError } from '../errors/app.error.js';
import type { AuthenticatedUser } from '../types/authenticated-user.js';
import type { PermissionCode } from '../constants/permissions.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionCode[]>(PERMISSIONS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);

    if (!required?.length) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    if (required.some((code) => code.startsWith('platform.')) && !req.user?.isPlatform) {
      throw AppError.forbidden(PlatformErrorCodes.PLATFORM_ONLY, 'Platform access only');
    }
    if (required.some((code) => !code.startsWith('platform.')) && req.user?.isPlatform) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    const held = new Set(req.user?.permissions ?? []);
    const missing = required.filter((code) => !held.has(code));

    if (missing.length) {
      throw AppError.forbidden(
        CommonErrorCodes.PERMISSION_DENIED,
        'You do not have permission to perform this action',
        { required: missing },
      );
    }

    return true;
  }
}
