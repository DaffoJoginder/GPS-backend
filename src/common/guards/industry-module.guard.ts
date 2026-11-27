import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { REQUIRE_MODULES_KEY } from '../decorators/require-module.decorator.js';
import { CommonErrorCodes } from '../constants/error-codes.js';
import type { IndustryModule } from '../constants/industry.constants.js';
import { AppError } from '../errors/app.error.js';
import type { AuthenticatedUser } from '../types/authenticated-user.js';

@Injectable()
export class IndustryModuleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<IndustryModule[]>(REQUIRE_MODULES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required?.length) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const actor = req.user;
    if (!actor || actor.isPlatform) return true;

    const enabled = new Set(actor.enabledModules ?? []);
    const missing = required.filter((code) => !enabled.has(code));
    if (missing.length) {
      throw AppError.forbidden(
        CommonErrorCodes.MODULE_DISABLED,
        'This module is not enabled for the organization',
        { required: missing },
      );
    }
    return true;
  }
}
