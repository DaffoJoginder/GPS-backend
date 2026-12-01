import { auditActor } from "../../core/audit/index.js";
import {
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError, toListResult } from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { dateInZone } from "../transport/index.js";
import { reaches } from "./alert-access.js";
import { alertResolved } from "./alert-events.js";
import type { AlertRaiser } from "./alert-raiser.js";
import { toAlertView, type AlertView } from "./alert.model.js";
import type { AlertRepos } from "./alert.repos.js";
import type { ListQuery, SosInput } from "./alert.validation.js";

/** Alerts for people: list, detail, acknowledge, resolve (site scope), and the field SOS. */
export class AlertService {
  constructor(
    private readonly repos: AlertRepos,
    private readonly transaction: TransactionRunner<AlertRepos>,
    private readonly raiser: AlertRaiser,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(actor: Actor, query: ListQuery, page: number, pageSize: number) {
    const orgId = getActorOrgId(actor);
    const sites = siteFilter(actor, "alert.view");
    if (query.siteId && sites && query.siteId.some((s) => !sites.includes(s))) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    const { data, total } = await this.repos.alerts.list(
      orgId,
      { siteIds: sites, ...query },
      page,
      pageSize,
    );
    return toListResult(data.map(toAlertView), total, page, pageSize);
  }

  async get(actor: Actor, id: string): Promise<AlertView> {
    return toAlertView(await this.load(actor, id, "alert.view"));
  }

  async acknowledge(
    actor: Actor,
    id: string,
    note?: string,
  ): Promise<AlertView> {
    const orgId = getActorOrgId(actor);
    const row = await this.load(actor, id, "alert.acknowledge");
    if (
      !(await this.repos.alerts.acknowledge(
        orgId,
        id,
        actor.userId,
        note || null,
      ))
    ) {
      throw new HttpError(
        409,
        row.status === "RESOLVED"
          ? MessageKey.ALERT_ALREADY_RESOLVED
          : MessageKey.ALERT_ALREADY_ACKNOWLEDGED,
      );
    }
    await this.repos.audit.record({
      orgId,
      actor: auditActor(actor),
      action: "ALERT_ACKNOWLEDGED",
      entityType: "alert",
      entityId: id,
      data: { type: row.type, vehicleId: row.vehicle_id },
    });
    await this.raiser.announceUpdated(orgId, [id]);
    return this.get(actor, id);
  }

  async resolve(actor: Actor, id: string, note?: string): Promise<AlertView> {
    const orgId = getActorOrgId(actor);
    const row = await this.load(actor, id, "alert.acknowledge");
    // The resolution, its audit entry and `alert.resolved` commit together.
    const resolved = await this.transaction(async (repos) => {
      if (
        !(await repos.alerts.resolve(orgId, id, actor.userId, note || null))
      ) {
        return false;
      }
      await repos.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "ALERT_RESOLVED",
        entityType: "alert",
        entityId: id,
        data: { type: row.type, vehicleId: row.vehicle_id },
      });
      await repos.events.publish(
        alertResolved(row, { at: this.now(), auto: false, by: actor.userId }),
      );
      return true;
    });
    if (!resolved) throw new HttpError(409, MessageKey.ALERT_ALREADY_RESOLVED);
    await this.raiser.announceUpdated(orgId, [id]);
    return this.get(actor, id);
  }

  /**
   * SOS from the field app (driver/attendant): for the trip or vehicle they
   * crew — or, for staff with alert.acknowledge at its site, any vehicle.
   * Idempotent per (user, clientRequestId): an offline app resending the
   * same press gets the same alert back (`created: false`).
   */
  async sos(
    actor: Actor,
    input: SosInput,
  ): Promise<{ alert: AlertView; created: boolean }> {
    const orgId = getActorOrgId(actor);
    const dedupeKey = `sos:${actor.userId}:${input.clientRequestId}`;
    const replay = await this.repos.alerts.findByDedupe(orgId, dedupeKey);
    // The key holds the caller's id, so a replay is always their own SOS
    // (a driver has no alert.view to read it through get()).
    if (replay)
      return { alert: await this.view(orgId, replay.id), created: false };

    const vehicleId = await this.sosVehicle(actor, orgId, input);
    const outcome = await this.raiser.raise({
      orgId,
      vehicleId,
      type: "SOS",
      source: "FIELD",
      dedupeKey,
      triggeredAt: this.now(),
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      raisedBy: actor.userId,
      data: {
        locationSource: input.lat === undefined ? "vehicle" : "phone",
        ...(input.note ? { note: input.note } : {}),
      },
    });
    switch (outcome.kind) {
      case "created":
        return { alert: outcome.alert, created: true };
      case "existing":
        return {
          alert: await this.view(orgId, outcome.alert.id),
          created: false,
        };
      default:
        // SOS is never disabled or merged; only a plan without alerts lands here.
        throw new HttpError(403, MessageKey.AUTH_FORBIDDEN);
    }
  }

  private async sosVehicle(actor: Actor, orgId: string, input: SosInput) {
    const { engine } = this.repos;
    const staffAt = (siteId: string | null) =>
      reaches(actor, "alert.acknowledge", siteId);
    if (input.tripId) {
      const trip = await engine.tripRef(orgId, input.tripId, actor.userId);
      if (!trip) throw new HttpError(404, MessageKey.ALERT_TRIP_NOT_FOUND);
      if (!trip.crew && !staffAt(trip.site_id)) {
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      }
      if (!trip.vehicle_id)
        throw new HttpError(400, MessageKey.ALERT_SOS_VEHICLE_REQUIRED);
      if (input.vehicleId && input.vehicleId !== trip.vehicle_id) {
        throw new HttpError(400, MessageKey.ALERT_INVALID_REQUEST);
      }
      return trip.vehicle_id;
    }
    const today = dateInZone(this.now(), await engine.orgTimezone(orgId));
    const crewed = await engine.crewVehicleIds(orgId, actor.userId, today);
    if (input.vehicleId) {
      const vehicle = await engine.vehicleRef(orgId, input.vehicleId);
      if (!vehicle)
        throw new HttpError(404, MessageKey.ALERT_VEHICLE_NOT_FOUND);
      if (!crewed.includes(vehicle.id) && !staffAt(vehicle.site_id)) {
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      }
      return vehicle.id;
    }
    if (crewed.length === 0)
      throw new HttpError(400, MessageKey.ALERT_SOS_VEHICLE_REQUIRED);
    return crewed[0];
  }

  private async view(orgId: string, id: string): Promise<AlertView> {
    const row = await this.repos.alerts.view(orgId, id);
    if (!row) throw new HttpError(404, MessageKey.ALERT_NOT_FOUND);
    return toAlertView(row);
  }

  private async load(
    actor: Actor,
    id: string,
    permission: "alert.view" | "alert.acknowledge",
  ) {
    const orgId = getActorOrgId(actor);
    const row = await this.repos.alerts.view(orgId, id);
    if (!row) throw new HttpError(404, MessageKey.ALERT_NOT_FOUND);
    if (!reaches(actor, permission, row.site_id)) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    return row;
  }
}
