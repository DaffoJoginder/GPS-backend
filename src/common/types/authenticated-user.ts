import type { PermissionCode } from '../constants/permissions.js';
import type { Industry, IndustryModule } from '../constants/industry.constants.js';
import type { TokenAudience } from '../constants/auth.constants.js';

export type UserScope = 'ORG' | 'SCHOOL';

/** What JwtStrategy puts on request.user. */
export interface AuthenticatedUser {
  userId: string;
  audience: TokenAudience;
  /** Absent for platform users. */
  organizationId?: string;
  industry?: Industry;
  enabledModules?: IndustryModule[];
  scope: UserScope;
  /** Populated for SCHOOL-scoped users; empty means "all schools in the org". */
  schoolIds: string[];
  permissions: PermissionCode[];
  sessionId: string;
  tokenVersion: number;
  isPlatform: boolean;
}
