import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { TRANSPORT_STORE, type TransportStore } from '../persistence/transport.store.js';
import { StopsService } from './stops.service.js';
import { TripSchedulerService } from './trip-scheduler.service.js';

const SCHOOL_A_ID = '7f3d2a1b-9c8e-4d6f-b012-345678901234';

const DEMO_STOPS = [
  { name: 'Gate 3, Sector 12', landmark: 'Near ATM', latitude: 28.618, longitude: 77.209, radiusMeters: 100 },
  { name: 'Sector 12 Park', landmark: 'Park entrance', latitude: 28.6139, longitude: 77.218, radiusMeters: 100 },
  { name: 'Market Road', landmark: 'Opposite bakery', latitude: 28.608, longitude: 77.209, radiusMeters: 80 },
];

@Injectable()
export class TransportBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(TransportBootstrapService.name);

  constructor(
    @Inject(TRANSPORT_STORE) private readonly store: TransportStore,
    private readonly stopService: StopsService,
    private readonly scheduler: TripSchedulerService,
  ) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const school = await this.store.findSchoolById(SCHOOL_A_ID);
    if (!school) return;

    const anchor = await this.stopService.ensureSchoolAnchor(school);
    const createdStops = [];
    for (const demo of DEMO_STOPS) {
      let stop = await this.store.findStopByName(school.id, demo.name);
      if (!stop) {
        stop = await this.store.insertStop({
          organizationId: school.organizationId,
          schoolId: school.id,
          ...demo,
          kind: 'STOP',
        });
      }
      createdStops.push(stop);
    }

    const vehicle = await this.store.findVehicleByRegistration(school.organizationId, 'DL1PC5678');

    let route = await this.store.findRouteByCode(school.id, 'R1-AM');
    if (!route) {
      route = await this.store.insertRoute({
        organizationId: school.organizationId,
        schoolId: school.id,
        code: 'R1-AM',
        name: 'Morning pickup — Sector 12',
        shift: 'MORNING',
        direction: 'PICKUP',
        daysOfWeek: [1, 2, 3, 4, 5],
        defaultVehicleId: vehicle?.id ?? null,
        active: true,
        distanceKm: 2.1,
        durationMinutes: 22,
      });
    }

    const existingStops = await this.store.countRouteStops(route.id);
    if (!existingStops && createdStops.length >= 2) {
      await this.store.insertRouteStops([
        { routeId: route.id, stopId: createdStops[0].id, sequence: 1, scheduledTime: '07:00' },
        { routeId: route.id, stopId: createdStops[1].id, sequence: 2, scheduledTime: '07:12' },
        { routeId: route.id, stopId: anchor.id, sequence: 3, scheduledTime: '07:22' },
      ]);
    }

    const vehicle2 = await this.store.findVehicleByRegistration(school.organizationId, 'DL1PC1234');
    let route2 = await this.store.findRouteByCode(school.id, 'R2-AM');
    if (!route2) {
      route2 = await this.store.insertRoute({
        organizationId: school.organizationId,
        schoolId: school.id,
        code: 'R2-AM',
        name: 'Morning pickup — Market Road',
        shift: 'MORNING',
        direction: 'PICKUP',
        daysOfWeek: [1, 2, 3, 4, 5],
        defaultVehicleId: vehicle2?.id ?? null,
        active: true,
        distanceKm: 1.4,
        durationMinutes: 16,
      });
    }
    const route2Stops = await this.store.countRouteStops(route2.id);
    const market = createdStops.find((s) => s.name.startsWith('Market'));
    if (!route2Stops && market) {
      await this.store.insertRouteStops([
        { routeId: route2.id, stopId: market.id, sequence: 1, scheduledTime: '07:10' },
        { routeId: route2.id, stopId: anchor.id, sequence: 2, scheduledTime: '07:26' },
      ]);
    }

    const holiday = await this.store.findHolidayOnDate(school.id, '2026-10-02');
    if (!holiday) {
      await this.store.insertHoliday({
        schoolId: school.id,
        date: '2026-10-02',
        name: 'Gandhi Jayanti',
        suspendsTransport: true,
      });
    }

    const created = await this.scheduler.generateTodayAndTomorrow();
    await this.store.syncSchoolRouteCount(school.id);
    if (vehicle) await this.store.syncVehicleRouteCount(vehicle.id);

    const diya = await this.store.findStudentByAdmission(school.id, 'A002');
    const marketStop = createdStops.find((s) => s.name.startsWith('Market'));
    if (diya && route2 && marketStop) {
      const row = await this.store.findActiveStudentAssignment(diya.id);
      if (row && row.pickupRouteId !== route2.id) {
        await this.store.updateStudentAssignment(row.id, {
          pickupRouteId: route2.id,
          dropRouteId: route2.id,
          pickupStopId: marketStop.id,
          dropStopId: marketStop.id,
        });
      }
    }

    logSeed(this.logger, `Seeded demo routes R1-AM/R2-AM and generated ${created} trip(s)`);
  }
}
