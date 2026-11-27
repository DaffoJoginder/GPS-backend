import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { aliasSiteRequest, aliasSiteResponse } from '../constants/schema-map.js';

/** API language: siteId / passengerId alias schoolId / studentId at this boundary only. */
@Injectable()
export class SiteAliasInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { query: Record<string, unknown>; body?: Record<string, unknown> }>();
    if (req.query && typeof req.query === 'object') aliasSiteRequest(req.query);
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) aliasSiteRequest(req.body);
    return next.handle().pipe(map((data) => aliasSiteResponse(data)));
  }
}
