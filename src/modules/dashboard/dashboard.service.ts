import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { dateInZone, wallTimeToInstant } from "../transport/index.js";
import type { DashboardRepository } from "./repository/dashboard.repository.js";

export interface DashboardView {
  generatedAt: string;
  date: string;
  timezone: string;
  siteId: string | null;
  fleet: {
    total: number;
    moving: number;
    idle: number;
    stopped: number;
    offline: number;
    noData: number;
    withoutDevice: number;
  };
  trips: {
    total: number;
    scheduled: number;
    inProgress: number;
    completed: number;
    missed: number;
    cancelled: number;
  };
  attendance: { boarded: number; alighted: number; absent: number } | null;
  alerts: {
    open: { critical: number; warning: number; info: number };
    raisedToday: number;
  };
  distanceKm: number;
  activeTrips: {
    id: string;
    routeCode: string;
    routeName: string;
    vehicleRegistration: string | null;
    startedAt: string | null;
    stopsReached: number;
    stopsTotal: number;
  }[];
  recentAlerts: {
    id: string;
    type: string;
    severity: string;
    status: string;
    vehicleRegistration: string | null;
    triggeredAt: string;
  }[];
}

/**
 * Today's KPIs for the caller's sites (report.view scope): fleet state
 * derived at read time like the live map, trips and attendance for today in
 * the organisation's time zone, unresolved alerts, distance driven today.
 * Every tile is one aggregate query; they run in parallel.
 */
export class DashboardService {
  constructor(
    private readonly repo: DashboardRepository,
    private readonly offlineSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async summary(actor: Actor, siteId?: string): Promise<DashboardView> {
    const orgId = getActorOrgId(actor);
    let sites = siteFilter(actor, "report.view");
    if (siteId) {
      assertSiteAccess(actor, "report.view", siteId);
      sites = [siteId];
    }
    const now = this.now();
    const timezone = await this.repo.timezone(orgId);
    const day = dateInZone(now, timezone);
    const dayStart = wallTimeToInstant(day, "00:00", timezone);
    // Attendance is passenger data: only for callers who may see riders.
    const withAttendance = actor.permissions.has("passenger.view");
    const [fleet, trips, attendance, alerts, meters, active, recent] =
      await Promise.all([
        this.repo.fleet(orgId, sites, now, this.offlineSeconds),
        this.repo.tripsByStatus(orgId, sites, day),
        withAttendance
          ? this.repo.attendanceByEvent(orgId, sites, day)
          : Promise.resolve(null),
        this.repo.alerts(orgId, sites, dayStart),
        this.repo.distanceMeters(orgId, sites, day),
        this.repo.activeTrips(orgId, sites, 10),
        this.repo.recentAlerts(orgId, sites, 5),
      ]);
    const trip = (status: string) => trips[status] ?? 0;
    return {
      generatedAt: now.toISOString(),
      date: day,
      timezone,
      siteId: siteId ?? null,
      fleet: {
        total: fleet.total,
        moving: fleet.moving,
        idle: fleet.idle,
        stopped: fleet.stopped,
        offline: fleet.offline,
        noData: fleet.no_data,
        withoutDevice: fleet.without_device,
      },
      trips: {
        total: Object.values(trips).reduce((a, b) => a + b, 0),
        scheduled: trip("SCHEDULED"),
        inProgress: trip("IN_PROGRESS"),
        completed: trip("COMPLETED"),
        missed: trip("MISSED"),
        cancelled: trip("CANCELLED"),
      },
      attendance: attendance
        ? {
            boarded: attendance.BOARDED ?? 0,
            alighted: attendance.ALIGHTED ?? 0,
            absent: attendance.ABSENT ?? 0,
          }
        : null,
      alerts: {
        open: {
          critical: alerts.open.CRITICAL ?? 0,
          warning: alerts.open.WARNING ?? 0,
          info: alerts.open.INFO ?? 0,
        },
        raisedToday: alerts.raised,
      },
      distanceKm: Math.round(meters / 100) / 10,
      activeTrips: active.map((t) => ({
        id: t.id,
        routeCode: t.route_code,
        routeName: t.route_name,
        vehicleRegistration: t.registration_number,
        startedAt: t.started_at ? new Date(t.started_at).toISOString() : null,
        stopsReached: t.reached,
        stopsTotal: t.total,
      })),
      recentAlerts: recent.map((a) => ({
        id: a.id,
        type: a.type,
        severity: a.severity,
        status: a.status,
        vehicleRegistration: a.registration_number,
        triggeredAt: new Date(a.triggered_at).toISOString(),
      })),
    };
  }
}
