import { TelemetryErrorCodes } from '../common/constants/error-codes.js';
import { TenantPermissions } from '../common/constants/permissions.js';
import { AppError } from '../common/errors/app.error.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.js';

export type RoomKind = 'org' | 'school' | 'vehicle' | 'route';

export interface ParsedRoom {
  kind: RoomKind;
  id: string;
}

/** Rooms are named `{kind}:{id}` per the spec's table. */
export function parseRoom(room: string): ParsedRoom {
  const [kind, id] = room.split(':');
  if (!id || !['org', 'school', 'vehicle', 'route'].includes(kind)) {
    throw AppError.badRequest(TelemetryErrorCodes.ROOM_ACCESS_DENIED, 'Malformed room name');
  }
  return { kind: kind as RoomKind, id };
}

export interface RouteRoomContext {
  /** Only known for a `route:*` room — resolved from student_guardians + the route's active trip. */
  isGuardianOfStudentOnRoute?: boolean;
  isDriverOrAttendantOnRoute?: boolean;
}

/**
 * TEL-07 — who can join which room. `org`/`school`/`vehicle` are scope checks
 * this function can fully decide; `route` additionally depends on the
 * parent-child link and whether a trip is IN_PROGRESS, which the caller
 * resolves from the DB and passes in as `ctx` (kept out of this pure check).
 */
export function assertCanJoinRoom(actor: AuthenticatedUser, room: string, ctx: RouteRoomContext = {}): ParsedRoom {
  const parsed = parseRoom(room);
  const held = new Set<string>(actor.permissions);
  const canViewLive = held.has(TenantPermissions.TRACKING_LIVE);

  switch (parsed.kind) {
    case 'org': {
      if (canViewLive && actor.scope === 'ORG') return parsed;
      break;
    }
    case 'school': {
      if (canViewLive && (actor.scope === 'ORG' || actor.schoolIds.includes(parsed.id))) return parsed;
      break;
    }
    case 'vehicle': {
      if (canViewLive || held.has(TenantPermissions.TRACKING_LIVE_OWN)) return parsed;
      break;
    }
    case 'route': {
      if (canViewLive || ctx.isDriverOrAttendantOnRoute) return parsed;
      // Parents can see the vehicle only while a trip for their child's route is
      // IN_PROGRESS, never outside trip hours — the caller only sets this true
      // when both conditions hold.
      if (ctx.isGuardianOfStudentOnRoute) return parsed;
      break;
    }
  }

  throw AppError.forbidden(TelemetryErrorCodes.ROOM_ACCESS_DENIED, 'You cannot join this room', {
    room,
  });
}
