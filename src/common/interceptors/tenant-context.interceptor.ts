import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, from, switchMap } from 'rxjs';
import { DataSource } from 'typeorm';
import type { AuthenticatedUser } from '../types/authenticated-user.js';

/**
 * Sets `app.current_org` for the request so Postgres RLS enforces tenant isolation.
 * Platform users run without it and rely on explicit org filters instead.
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(private readonly dataSource: DataSource) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const organizationId = req.user?.organizationId;

    if (!organizationId) return next.handle();

    return from(
      this.dataSource.query('SELECT set_config($1, $2, true)', [
        'app.current_org',
        organizationId,
      ]),
    ).pipe(switchMap(() => next.handle()));
  }
}
