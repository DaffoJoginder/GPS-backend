import { TenantPermissions } from '../../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';

export type OrgVehicleScope = {
  organizationId: string;
  schoolIds: string[] | null;
};

export function isParentViewer(actor: AuthenticatedUser): boolean {
  const held = new Set(actor.permissions);
  return held.has(TenantPermissions.TRACKING_LIVE) && !held.has(TenantPermissions.VEHICLE_VIEW);
}

export function canSeeLive(actor: AuthenticatedUser): boolean {
  const held = new Set(actor.permissions);
  return held.has(TenantPermissions.TRACKING_LIVE) || held.has(TenantPermissions.TRACKING_LIVE_OWN);
}

export function orgScopeForActor(actor: AuthenticatedUser): OrgVehicleScope | null {
  const organizationId = actor.organizationId;
  if (!organizationId) return null;
  if (actor.scope === 'SCHOOL') {
    if (!actor.schoolIds.length) return null;
    return { organizationId, schoolIds: actor.schoolIds };
  }
  return { organizationId, schoolIds: null };
}
