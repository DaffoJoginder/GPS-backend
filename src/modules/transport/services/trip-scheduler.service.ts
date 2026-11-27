import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JobLockService } from '../../../common/jobs/job-lock.service.js';
import { isTransportSuspendedOn } from '../../schools/utils/holiday.util.js';
import {
  TRANSPORT_STORE,
  type TransportSchool,
  type TransportStore,
} from '../persistence/transport.store.js';
import { addCalendarDays, calendarDateInTimeZone, localHourMinute, wallTimeToDate } from '../utils/clock.util.js';
import { shouldGenerateTrip } from '../utils/trip-schedule.util.js';

const SCHEDULER_HOUR = 0;
const SCHEDULER_MINUTE = 30;

@Injectable()
export class TripSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TripSchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(TRANSPORT_STORE) private readonly store: TransportStore,
    private readonly locks: JobLockService,
  ) {}

  async onModuleInit() {
    this.timer = setInterval(() => {
      this.tick().catch((error) => this.logger.warn(error.message));
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    const schools = await this.store.listActiveSchools();
    for (const school of schools) {
      const tz = school.timezone || 'Asia/Kolkata';
      const { hour, minute } = localHourMinute(now, tz);
      if (hour !== SCHEDULER_HOUR || minute !== SCHEDULER_MINUTE) continue;
      const date = calendarDateInTimeZone(now, tz);
      if (!(await this.locks.acquire('trip-scheduler', `${school.id}:${date}`, 86_400))) continue;
      await this.generateForSchoolDate(school, date);
    }
  }

  async generateForDate(isoDate: string, schoolId?: string) {
    const date = isoDate.slice(0, 10);
    const schools = schoolId
      ? [await this.store.findSchoolById(schoolId)].filter((row): row is TransportSchool => Boolean(row))
      : await this.store.listActiveSchools();
    let created = 0;
    for (const school of schools) {
      created += await this.generateForSchoolDate(school, date);
    }
    return { date, created };
  }

  async generateTodayAndTomorrow() {
    const schools = await this.store.listActiveSchools();
    let created = 0;
    for (const school of schools) {
      const tz = school.timezone || 'Asia/Kolkata';
      const today = calendarDateInTimeZone(new Date(), tz);
      created += await this.generateForSchoolDate(school, today);
      created += await this.generateForSchoolDate(school, addCalendarDays(today, 1));
    }
    return created;
  }

  private async generateForSchoolDate(school: TransportSchool, isoDate: string): Promise<number> {
    const holidayRows = await this.store.listHolidaysForSchool(school.id);
    const isHoliday = isTransportSuspendedOn(
      holidayRows.map((row) => ({ date: row.date, suspendsTransport: row.suspendsTransport })),
      isoDate,
    );
    const routes = await this.store.listActiveRoutesAtSchool(school.id);
    let created = 0;

    for (const route of routes) {
      const stops = await this.store.listRouteStops(route.id);
      if (stops.length < 2) continue;

      let vehicleInMaintenance = false;
      if (route.defaultVehicleId) {
        const vehicle = await this.store.findVehicleById(route.defaultVehicleId);
        vehicleInMaintenance = vehicle?.status === 'MAINTENANCE';
      }

      if (
        !shouldGenerateTrip({
          routeActive: route.active,
          daysOfWeek: route.daysOfWeek,
          date: new Date(`${isoDate}T12:00:00`),
          isHoliday,
          vehicleInMaintenance,
        })
      ) {
        continue;
      }

      const existing = await this.store.findTripOnRouteDate(route.id, isoDate);
      if (existing) continue;

      const tz = school.timezone || 'Asia/Kolkata';
      const plannedStart = wallTimeToDate(isoDate, stops[0].scheduledTime, tz);
      const plannedEnd = wallTimeToDate(isoDate, stops[stops.length - 1].scheduledTime, tz);
      const staff = route.defaultVehicleId ? await this.store.listStaffOnVehicle(route.defaultVehicleId) : [];
      const driver = staff.find((row) => row.assignmentRole === 'PRIMARY');
      const attendant = staff.find((row) => row.assignmentRole === 'BACKUP');

      try {
        const trip = await this.store.insertScheduledTrip({
          organizationId: school.organizationId,
          schoolId: school.id,
          routeId: route.id,
          tripDate: isoDate,
          vehicleId: route.defaultVehicleId,
          driverId: driver?.userId ?? null,
          attendantId: attendant?.userId ?? null,
          plannedStart,
          plannedEnd,
        });
        await this.store.insertTripStopEvents(
          stops.map((row) => ({
            tripId: trip.id,
            stopId: row.stopId,
            sequence: row.sequence,
            scheduledAt: wallTimeToDate(isoDate, row.scheduledTime, tz),
          })),
        );
        created += 1;
        this.logger.log(`event trip.scheduled.v1 ${JSON.stringify({ tripId: trip.id, routeId: route.id, date: isoDate })}`);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === '23505') continue;
        throw error;
      }
    }
    return created;
  }
}
