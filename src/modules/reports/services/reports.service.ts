import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import { ReportErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { calendarDateInTimeZone } from '../../transport/utils/clock.util.js';
import { assertReportRange, rangeBounds } from '../../dashboard/utils/date-range.util.js';
import { requireOrg, resolveScopedSchoolIds } from '../../dashboard/utils/scope-schools.util.js';
import { REPORT_CATALOG } from '../catalog.js';
import type { ListReportDto } from '../dto/list-report.dto.js';
import { REPORTS_STORE, type ReportsScope, type ReportsStore } from '../persistence/reports.store.js';

const P2 = new Set(['RPT-05', 'RPT-06', 'RPT-07', 'RPT-08', 'RPT-09']);

@Injectable()
export class ReportsService {
  constructor(@Inject(REPORTS_STORE) private readonly store: ReportsStore) {}

  catalogue() {
    return {
      data: REPORT_CATALOG.map((row) => ({
        ...row,
        available: row.phase === 'MVP',
      })),
    };
  }

  async query(reportCode: string, dto: ListReportDto, actor: AuthenticatedUser) {
    const ctx = await this.context(dto, actor);
    if (P2.has(reportCode)) throw new NotImplementedException(reportCode);
    const { rows, columns } = await this.rows(reportCode, ctx);
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const start = (page - 1) * limit;
    return {
      reportCode,
      columns,
      totals: { rows: rows.length },
      ...paginate(rows.slice(start, start + limit) as Record<string, unknown>[], rows.length, { page, limit }),
    };
  }

  async allRows(reportCode: string, dto: Partial<ListReportDto>, actor: AuthenticatedUser) {
    const ctx = await this.context(dto, actor);
    if (P2.has(reportCode)) throw new NotImplementedException(reportCode);
    return this.rows(reportCode, ctx);
  }

  private async context(dto: Partial<ListReportDto>, actor: AuthenticatedUser): Promise<ReportsScope> {
    const orgId = requireOrg(actor);
    const schoolIds = resolveScopedSchoolIds(actor, dto.schoolId || undefined);
    const tz = await this.timezone(schoolIds?.[0]);
    const today = calendarDateInTimeZone(new Date(), tz);
    const from = (dto.from || today).slice(0, 10);
    const to = (dto.to || today).slice(0, 10);
    assertReportRange(from, to);
    const bounds = rangeBounds(from, to, tz);
    return {
      orgId,
      schoolIds,
      from,
      to,
      start: bounds.start,
      end: bounds.end,
      routeId: dto.routeId,
      vehicleId: dto.vehicleId,
      driverId: dto.driverId,
      type: dto.type,
      status: dto.status,
    };
  }

  private async rows(reportCode: string, ctx: ReportsScope) {
    if (reportCode === 'RPT-01') return this.tripSummary(ctx);
    if (reportCode === 'RPT-02') return this.overspeed(ctx);
    if (reportCode === 'RPT-03') return this.distance(ctx);
    if (reportCode === 'RPT-04') return this.alertSummary(ctx);
    throw AppError.notFound(ReportErrorCodes.REPORT_NOT_FOUND, 'Unknown report');
  }

  private async tripSummary(ctx: ReportsScope) {
    const trips = await this.store.findTripsForSummary(ctx);
    const distanceByKey = await this.store.findDistancesByVehicles(
      trips.map((row) => row.vehicleId).filter((id): id is string => Boolean(id)),
    );
    const overspeed = await this.store.findOverspeedAlertsForTrips(ctx.orgId, trips.map((row) => row.id));
    const peakByTrip = new Map<string, number>();
    for (const alert of overspeed) {
      if (!alert.tripId) continue;
      peakByTrip.set(alert.tripId, Math.max(peakByTrip.get(alert.tripId) ?? 0, alert.peakSpeedKmph));
    }
    const rows = trips.map((trip) => ({
      tripId: trip.id,
      date: trip.tripDate,
      routeCode: trip.routeCode,
      routeName: trip.routeName,
      vehicle: trip.vehicleRegistration,
      plannedStart: trip.plannedStart?.toISOString() ?? '',
      actualStart: trip.startedAt?.toISOString() ?? '',
      plannedEnd: trip.plannedEnd?.toISOString() ?? '',
      actualEnd: trip.endedAt?.toISOString() ?? '',
      distanceKm: trip.vehicleId ? Math.round(((distanceByKey.get(`${trip.vehicleId}:${trip.tripDate}`) ?? 0) / 1000) * 10) / 10 : 0,
      maxSpeedKmph: peakByTrip.get(trip.id) || null,
      status: trip.status,
    }));
    return {
      columns: ['date', 'routeCode', 'vehicle', 'plannedStart', 'actualStart', 'plannedEnd', 'actualEnd', 'distanceKm', 'maxSpeedKmph', 'status'],
      rows,
    };
  }

  private async overspeed(ctx: ReportsScope) {
    const alerts = await this.store.findOverspeedAlertsInRange(ctx);
    const vehicleIds = [...new Set(alerts.map((row) => row.vehicleId))];
    const staff = await this.store.findPrimaryDrivers(vehicleIds);
    const driverByVehicle = new Map(staff.map((row) => [row.vehicleId, row]));
    const rows = alerts
      .filter((row) => !ctx.driverId || driverByVehicle.get(row.vehicleId)?.userId === ctx.driverId)
      .map((alert) => ({
        alertId: alert.id,
        at: alert.createdAt.toISOString(),
        vehicle: alert.vehicleRegistration,
        driver: driverByVehicle.get(alert.vehicleId)?.name ?? '',
        peakSpeedKmph: alert.peakSpeedKmph,
        durationSeconds: alert.durationSeconds,
        lat: alert.lat,
        lng: alert.lng,
        status: alert.status,
      }));
    return {
      columns: ['at', 'vehicle', 'driver', 'peakSpeedKmph', 'durationSeconds', 'lat', 'lng', 'status'],
      rows,
    };
  }

  private async distance(ctx: ReportsScope) {
    const rows = (await this.store.findDailyDistances(ctx)).map((row) => ({
      date: row.day,
      vehicle: row.vehicleRegistration,
      vehicleId: row.vehicleId,
      distanceKm: Math.round((row.distanceM / 1000) * 10) / 10,
    }));
    return { columns: ['date', 'vehicle', 'distanceKm'], rows };
  }

  private async alertSummary(ctx: ReportsScope) {
    const rows = (await this.store.findAlertsForSummary(ctx)).map((alert) => ({
      alertId: alert.id,
      at: alert.createdAt.toISOString(),
      type: alert.type,
      severity: alert.severity,
      status: alert.status,
      vehicle: alert.vehicleRegistration,
    }));
    return { columns: ['at', 'type', 'severity', 'status', 'vehicle'], rows };
  }

  private async timezone(schoolId?: string) {
    if (!schoolId) return 'Asia/Kolkata';
    const timezone = await this.store.findSchoolTimezone(schoolId);
    return timezone || 'Asia/Kolkata';
  }
}
