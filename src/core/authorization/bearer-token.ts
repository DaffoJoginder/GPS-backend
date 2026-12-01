import type { Request } from "express";

/** Shared by requireAuth and requirePermission so the Bearer-parsing logic lives in one place. */
export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : undefined;
}
