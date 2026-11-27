import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { AuditLogService } from '../../modules/system/audit/services/audit-log.service.js';
import {
  auditAction,
  auditEntityType,
  idFromResult,
  sessionUserFromResult,
  shouldSkipAudit,
} from '../../modules/system/audit/utils/audit-request.util.js';
import type { AuthenticatedUser } from '../types/authenticated-user.js';

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditLogService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    if (!MUTATING.has(req.method) || shouldSkipAudit(req)) return next.handle();

    const action = req.method === 'POST' ? 'CREATE' : req.method === 'DELETE' ? 'DELETE' : 'UPDATE';
    const entityType = auditEntityType(req);
    const entityId = typeof req.params?.id === 'string' ? req.params.id : null;
    const before = (req as Request & { auditBefore?: unknown }).auditBefore ?? null;

    return next.handle().pipe(
      tap((result) => {
        const user = req.user;
        const nested = sessionUserFromResult(result);
        void this.audit
          .write({
            organizationId: user?.organizationId ?? nested?.organizationId ?? null,
            actorUserId: user && !user.isPlatform ? user.userId : nested && !nested.isPlatform ? nested.id : null,
            actorPlatformUserId: user?.isPlatform ? user.userId : nested?.isPlatform ? nested.id : null,
            action: auditAction(req, action),
            entityType,
            entityId: entityId ?? idFromResult(result) ?? nested?.id ?? null,
            before,
            after: result ?? req.body,
            ip: req.ip,
            userAgent: req.get('user-agent'),
          })
          .catch(() => undefined);
      }),
    );
  }
}
