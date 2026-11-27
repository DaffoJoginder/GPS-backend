import type { Request } from 'express';

const SKIP = [
  '/health/',
  '/files/raw/',
  '/files/download/',
  '/webhooks/',
  '/auth/refresh',
  '/auth/otp/',
];

export function shouldSkipAudit(req: Request) {
  const path = `${req.baseUrl ?? ''}${req.path ?? req.url ?? ''}`;
  return SKIP.some((prefix) => path.includes(prefix));
}

export function auditEntityType(req: Request) {
  const path = `${req.baseUrl ?? ''}${req.route?.path ?? req.path ?? ''}`;
  const parts = path
    .split('/')
    .filter((part) => part && !part.startsWith(':') && part !== 'api' && part !== 'v1');
  return parts[0] || 'unknown';
}

export function auditAction(req: Request, fallback: string) {
  const path = `${req.baseUrl ?? ''}${req.path ?? ''}`;
  if (path.includes('/auth/login') || path.includes('/platform/auth/login')) return 'LOGIN';
  if (path.includes('/auth/logout')) return 'LOGOUT';
  return fallback;
}

export function idFromResult(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const id = (result as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

export function sessionUserFromResult(result: unknown): {
  id: string;
  organizationId?: string | null;
  isPlatform?: boolean;
} | null {
  if (!result || typeof result !== 'object') return null;
  const user = (result as { user?: unknown }).user;
  if (!user || typeof user !== 'object') return null;
  const id = (user as { id?: unknown }).id;
  if (typeof id !== 'string') return null;
  const organizationId = (user as { organizationId?: unknown }).organizationId;
  return {
    id,
    organizationId: typeof organizationId === 'string' ? organizationId : null,
    isPlatform: Boolean((user as { isPlatform?: unknown }).isPlatform),
  };
}
