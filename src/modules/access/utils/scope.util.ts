import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { RoleScope } from '../../../common/constants/rbac.constants.js';

/**
 * No privilege escalation (business rule): an actor can only grant permission
 * codes they themselves hold.
 */
export function assertNoPrivilegeEscalation(actor: AuthenticatedUser, requested: string[]): void {
  const held = new Set<string>(actor.permissions);
  const escalating = requested.filter((code) => !held.has(code));

  if (escalating.length > 0) {
    throw AppError.forbidden(
      RbacErrorCodes.PRIVILEGE_ESCALATION,
      'You cannot grant permissions you do not hold',
      { escalating },
    );
  }
}

/**
 * SCHOOL scope requires at least one school; ORG scope covers current and future
 * schools and must not carry an explicit school list.
 */
export function assertValidScopeShape(scope: RoleScope, schoolIds: string[] | undefined): void {
  if (scope === 'SCHOOL' && (!schoolIds || schoolIds.length === 0)) {
    throw AppError.badRequest(
      RbacErrorCodes.SCHOOL_SCOPE_REQUIRES_SCHOOLS,
      'SCHOOL scope requires at least one school',
    );
  }
}

/**
 * SCHOOL-scoped actors cannot grant ORG scope — that would cover schools
 * outside their own set, including future schools.
 */
export function assertScopeAssignable(actor: AuthenticatedUser, scope: RoleScope): void {
  if (scope === 'ORG' && actor.scope !== 'ORG') {
    throw AppError.forbidden(
      RbacErrorCodes.SCOPE_OUT_OF_BOUNDS,
      'You cannot assign organization-wide access',
    );
  }
}

/** SCHOOL-scoped actors may only read resources for schools in their allowed set. */
export function assertSchoolAccessible(actor: AuthenticatedUser, schoolId: string): void {
  if (actor.scope === 'ORG') return;
  if (!actor.schoolIds.includes(schoolId)) {
    throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this school');
  }
}

/**
 * A SCHOOL-scoped actor may only assign schools within their own scope; an
 * ORG-scoped actor may assign any school in the organization.
 */
export function assertSchoolsInActorScope(actor: AuthenticatedUser, schoolIds: string[]): void {
  if (actor.scope === 'ORG') return;

  const allowed = new Set(actor.schoolIds);
  const outOfBounds = schoolIds.filter((id) => !allowed.has(id));

  if (outOfBounds.length > 0) {
    throw AppError.forbidden(
      RbacErrorCodes.SCOPE_OUT_OF_BOUNDS,
      'You cannot assign schools outside your own scope',
      { outOfBounds },
    );
  }
}
