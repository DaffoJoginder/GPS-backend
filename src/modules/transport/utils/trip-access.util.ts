import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';

/**
 * `trip.view` / `trip.view.own` (P2) is an OR, not the AND `PermissionsGuard`
 * enforces — so this route is left undecorated and the service calls this once
 * the trip is loaded: general viewers pass on the permission alone; a driver or
 * attendant holding only `trip.view.own` must additionally be assigned to the trip.
 */
export function assertCanViewTrip(
  actor: AuthenticatedUser,
  trip: { driverId?: string | null; attendantId?: string | null },
): void {
  const held = new Set<string>(actor.permissions);

  if (held.has(TenantPermissions.TRIP_VIEW)) return;

  const isAssigned = actor.userId === trip.driverId || actor.userId === trip.attendantId;
  if (held.has(TenantPermissions.TRIP_VIEW_OWN) && isAssigned) return;

  throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot view this trip');
}

/** Drivers may operate only their assigned trip; TM with trip.view may operate any. */
export function assertCanOperateTrip(
  actor: AuthenticatedUser,
  trip: { driverId?: string | null; attendantId?: string | null },
): void {
  const held = new Set<string>(actor.permissions);
  if (!held.has(TenantPermissions.TRIP_OPERATE)) {
    throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot operate this trip');
  }
  if (held.has(TenantPermissions.TRIP_VIEW)) return;
  const isAssigned = actor.userId === trip.driverId || actor.userId === trip.attendantId;
  if (isAssigned) return;
  throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot operate this trip');
}
