import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { calendarDateInTimeZone } from '../../transport/utils/clock.util.js';
import { FIELD_STORE, type FieldStore } from '../persistence/field.store.js';

@Injectable()
export class FieldBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(FieldBootstrapService.name);

  constructor(@Inject(FIELD_STORE) private readonly store: FieldStore) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const vehicle = await this.store.findVehicleByRegistration('DL1PC5678');
    const driver = await this.store.findUserByEmail('aman@dps.edu');
    const attendant = await this.store.findUserByEmail('nisha@dps.edu');
    if (!vehicle || !driver || !attendant) return;

    const existing = await this.store.findStaffAssignment(vehicle.id, attendant.id);
    if (!existing) {
      await this.store.createBackupStaff({
        vehicleId: vehicle.id,
        userId: attendant.id,
        validFrom: '2026-09-01',
      });
    }

    const today = calendarDateInTimeZone(new Date(), 'Asia/Kolkata');
    const open = await this.store.findTripsForVehicleOnDate(vehicle.id, today);
    for (const trip of open) {
      const patch: { driverId?: string; attendantId?: string } = {};
      if (!trip.driverId) patch.driverId = driver.id;
      if (!trip.attendantId) patch.attendantId = attendant.id;
      if (patch.driverId || patch.attendantId) await this.store.assignTripCrew(trip.id, patch);
    }
    this.logger.log(`Field crew assigned on ${open.length} trip(s) for ${vehicle.registrationNumber}`);
  }
}
