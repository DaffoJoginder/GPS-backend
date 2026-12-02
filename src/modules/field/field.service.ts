import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import type { Readable } from "node:stream";
import type {
  FileReferences,
  FileStorage,
  StoredFileRow,
} from "../../core/storage/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { TripRosterReader } from "../passenger/index.js";
import { dateInZone } from "../transport/index.js";
import {
  toFieldTripView,
  type FieldTripDetail,
  type FieldToday,
} from "./field.model.js";
import type { FieldRepository } from "./repository/field.repository.js";

/**
 * The field app (drivers, attendants): today's trips the caller crews, and
 * one of them with its stops, roster and what the caller may do. Crew means
 * the trip's driver or attendant staff profile is linked to the caller's
 * account — holding `trip.view` at the site is not enough here; staff use
 * the transport screens. Start/end, attendance and SOS go through the
 * shared endpoints (/api/trips/:id/start|end, /attendance/batch,
 * /api/alerts/sos), which apply the same crew rule to drivers and attendants.
 */
export class FieldService {
  constructor(
    private readonly repo: FieldRepository,
    private readonly rosters: TripRosterReader,
    private readonly photos: { files: FileReferences; storage: FileStorage },
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Today in the organisation's time zone. */
  private async today(orgId: string): Promise<string> {
    const zone = await this.repo.orgTimezone(orgId);
    try {
      return dateInZone(this.now(), zone);
    } catch {
      return dateInZone(this.now(), "UTC");
    }
  }

  async todayTrips(actor: Actor): Promise<FieldToday> {
    const orgId = getActorOrgId(actor);
    const date = await this.today(orgId);
    const rows = await this.repo.crewTrips(orgId, actor.userId, date);
    return { date, trips: rows.map(toFieldTripView) };
  }

  /** A trip the caller crews: 404 when it doesn't exist, 403 when they aren't its crew. */
  private async crewTrip(actor: Actor, tripId: string) {
    const orgId = getActorOrgId(actor);
    const row = await this.repo.trip(orgId, actor.userId, tripId);
    if (!row) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    if (!row.crew_role) {
      throw new HttpError(403, MessageKey.FIELD_NOT_CREW);
    }
    return { orgId, row };
  }

  /**
   * A rider's photo for the crew roster: only crew of the trip, only riders
   * on its roster (else 404), without `passenger.view`.
   */
  async rosterPhoto(
    actor: Actor,
    tripId: string,
    passengerId: string,
  ): Promise<{ file: StoredFileRow; stream: Readable }> {
    const { orgId } = await this.crewTrip(actor, tripId);
    const fileId = await this.rosters.rosterPhotoFileId(
      actor,
      tripId,
      passengerId,
    );
    const file = fileId
      ? await this.photos.files.findById(orgId, fileId)
      : undefined;
    if (!file || file.purpose !== "PASSENGER_PHOTO") {
      throw new HttpError(404, MessageKey.FILE_NOT_FOUND);
    }
    const stream = await this.photos.storage.open(file.storage_key);
    if (!stream) throw new HttpError(404, MessageKey.FILE_NOT_FOUND);
    return { file, stream };
  }

  async trip(actor: Actor, tripId: string): Promise<FieldTripDetail> {
    const { orgId, row } = await this.crewTrip(actor, tripId);
    const holds = (code: string) => actor.permissions.has(code);
    const running = row.status === "IN_PROGRESS";
    const markable = holds("attendance.mark");
    const [stops, roster] = await Promise.all([
      this.repo.stops(orgId, row.id),
      markable ? this.rosters.roster(actor, row.id) : Promise.resolve(null),
    ]);
    return {
      ...toFieldTripView(row),
      stops: stops.map((s) => ({
        stopId: s.stop_id,
        sequence: s.sequence,
        name: s.name,
        latitude: s.latitude,
        longitude: s.longitude,
        scheduledAt: s.scheduled_at.toISOString(),
        arrivedAt: s.arrived_at?.toISOString() ?? null,
        departedAt: s.departed_at?.toISOString() ?? null,
        status: s.status,
      })),
      actions: {
        start:
          holds("trip.operate") &&
          row.status === "SCHEDULED" &&
          row.vehicle_id !== null,
        end: holds("trip.operate") && running,
        // New marks only while running; queued ones still sync just after the end.
        markAttendance: markable && running,
        sos: holds("alert.raise_sos") && row.vehicle_id !== null,
      },
      roster,
    };
  }
}
