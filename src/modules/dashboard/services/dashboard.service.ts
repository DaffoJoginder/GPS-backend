import { Inject, Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../../common/redis/redis.service.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { addCalendarDays, calendarDateInTimeZone } from '../../transport/utils/clock.util.js';
import type { DashboardSummaryQueryDto, DashboardTrendsQueryDto } from '../dto/dashboard-query.dto.js';
import {
  DASHBOARD_CACHE_TTL_SECONDS,
  OFFLINE_AFTER_MS,
  isOnTime,
  rangeBounds,
} from '../utils/date-range.util.js';
import { requireOrg, resolveScopedSchoolIds } from '../utils/scope-schools.util.js';
import { DASHBOARD_STORE, type DashboardStore } from '../persistence/dashboard.store.js';

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly redis: RedisService,
    @Inject(DASHBOARD_STORE) private readonly store: DashboardStore,
  ) {}

  async summary(query: DashboardSummaryQueryDto, actor: AuthenticatedUser) {
    const orgId = requireOrg(actor);
    const schoolIds = resolveScopedSchoolIds(actor, query.schoolId);
    const tz = await this.timezone(schoolIds?.[0]);
    const today = calendarDateInTimeZone(new Date(), tz);
    const includePassengers = (actor.enabledModules ?? []).includes('passengers');
    const cacheKey = `dashboard:summary:${orgId}:${schoolIds?.join(',') || 'all'}:${today}:${includePassengers ? 'pax' : 'fleet'}`;
    try {
      const cached = await this.redis.client.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch {
      /* cache is best-effort */
    }

    const payload = await this.computeSummary(orgId, schoolIds, tz, today, includePassengers);
    try {
      await this.redis.client.set(cacheKey, JSON.stringify(payload), 'EX', DASHBOARD_CACHE_TTL_SECONDS);
    } catch (error) {
      this.logger.warn((error as Error).message);
    }
    return payload;
  }

  async trends(query: DashboardTrendsQueryDto, actor: AuthenticatedUser) {
    const orgId = requireOrg(actor);
    const schoolIds = resolveScopedSchoolIds(actor, query.schoolId);
    const tz = await this.timezone(schoolIds?.[0]);
    const today = calendarDateInTimeZone(new Date(), tz);
    const days = query.days ?? 7;
    const from = addCalendarDays(today, -(days - 1));
    const series: { date: string; value: number; label?: string }[] = [];

    for (let i = 0; i < days; i += 1) {
      const date = addCalendarDays(from, i);
      if (query.metric === 'alerts') {
        const { start, end } = rangeBounds(date, date, tz);
        series.push({ date, value: await this.store.countAlertsInRange(orgId, schoolIds, start, end) });
        continue;
      }
      if (query.metric === 'trips') {
        series.push({ date, value: await this.store.countTripsOnDate(orgId, schoolIds, date) });
        continue;
      }
      const arrivals = await this.store.findArrivalsOnDate(orgId, schoolIds, date);
      const onTime = arrivals.filter((row) => isOnTime(row.delaySeconds)).length;
      series.push({
        date,
        value: arrivals.length ? Math.round((onTime / arrivals.length) * 1000) / 10 : 0,
        label: `${onTime}/${arrivals.length}`,
      });
    }

    return { metric: query.metric ?? 'onTime', days, timezone: tz, series };
  }

  private async computeSummary(
    orgId: string,
    schoolIds: string[] | null,
    tz: string,
    today: string,
    includePassengers: boolean,
  ) {
    const vehicles = await this.store.findVehiclesInScope(orgId, schoolIds);
    const vehicleIds = vehicles.map((row) => row.id);
    const liveRows = await this.store.findLiveStatuses(vehicleIds);
    const liveByVehicle = new Map(liveRows.map((row) => [row.vehicleId, row]));
    const openTrips = await this.store.findTripsOnDate(orgId, schoolIds, today, 'IN_PROGRESS');
    const inProgressVehicles = new Set(openTrips.map((row) => row.vehicleId).filter(Boolean));

    const fleetStatus = { MOVING: 0, IDLE: 0, STOPPED: 0, OFFLINE: 0 };
    let activeVehiclesNow = 0;
    for (const vehicle of vehicles) {
      const state = liveByVehicle.get(vehicle.id)?.movementState ?? 'OFFLINE';
      fleetStatus[state] += 1;
      if ((state === 'MOVING' || state === 'IDLE') && inProgressVehicles.has(vehicle.id)) activeVehiclesNow += 1;
    }

    const tripRows = await this.store.findTripsOnDate(orgId, schoolIds, today);
    const todaysTrips = {
      scheduled: tripRows.filter((row) => row.status === 'SCHEDULED').length,
      inProgress: tripRows.filter((row) => row.status === 'IN_PROGRESS').length,
      completed: tripRows.filter((row) => row.status === 'COMPLETED').length,
      missed: tripRows.filter((row) => row.status === 'MISSED').length,
      cancelled: tripRows.filter((row) => row.status === 'CANCELLED').length,
      total: tripRows.length,
    };

    const arrivals = await this.store.findArrivalsOnDate(orgId, schoolIds, today);
    const onTimeCount = arrivals.filter((row) => isOnTime(row.delaySeconds)).length;

    const { start, end } = rangeBounds(today, today, tz);
    const todaysAlerts = await this.store.findAlertsInRange(orgId, schoolIds, start, end);
    const byType: Record<string, number> = {};
    const bySeverity: Record<string, number> = {};
    for (const alert of todaysAlerts) {
      byType[alert.type] = (byType[alert.type] ?? 0) + 1;
      bySeverity[alert.severity] = (bySeverity[alert.severity] ?? 0) + 1;
    }

    const installs = await this.store.findActiveInstalls(vehicleIds);
    const cutoff = Date.now() - OFFLINE_AFTER_MS;
    const offlineDevices = installs.filter((row) => {
      const live = liveByVehicle.get(row.vehicleId);
      return !live?.recordedAt || live.recordedAt.getTime() < cutoff;
    }).length;

    const routeIds = [...new Set(tripRows.map((row) => row.routeId))];
    let studentsTransported = 0;
    if (includePassengers && routeIds.length) {
      studentsTransported = await this.store.findAssignedStudentCountOnRoutes(routeIds);
    }

    return {
      generatedAt: new Date().toISOString(),
      timezone: tz,
      date: today,
      schoolIds: schoolIds ?? 'ALL',
      activeVehiclesNow,
      fleetStatus,
      todaysTrips,
      onTime: {
        percent: arrivals.length ? Math.round((onTimeCount / arrivals.length) * 1000) / 10 : 0,
        arrivals: arrivals.length,
        onTimeCount,
      },
      alertsToday: {
        total: todaysAlerts.length,
        openCritical: todaysAlerts.filter((row) => row.severity === 'CRITICAL' && row.status === 'OPEN').length,
        byType,
        bySeverity,
        recent: todaysAlerts
          .slice()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 6)
          .map((row) => ({
            id: row.id,
            type: row.type,
            severity: row.severity,
            status: row.status,
            vehicleId: row.vehicleId,
            createdAt: row.createdAt.toISOString(),
          })),
      },
      offlineDevices,
      studentsTransported,
    };
  }

  private async timezone(schoolId?: string) {
    if (!schoolId) return 'Asia/Kolkata';
    const timezone = await this.store.findSchoolTimezone(schoolId);
    return timezone || 'Asia/Kolkata';
  }
}
