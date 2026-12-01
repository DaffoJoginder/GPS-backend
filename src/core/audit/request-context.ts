import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";

export interface AuditRequestContext {
  ip: string | null;
  userAgent: string | null;
}

const storage = new AsyncLocalStorage<AuditRequestContext>();

/**
 * Express middleware (app.ts): makes the caller's IP and user agent
 * available to the audit writer anywhere in the request, so services don't
 * thread them through every call.
 */
export function auditRequestContext(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  storage.run(
    {
      ip: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
    },
    next,
  );
}

export function currentAuditContext(): AuditRequestContext {
  return storage.getStore() ?? { ip: null, userAgent: null };
}
