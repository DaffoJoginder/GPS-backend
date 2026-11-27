import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertEntity } from '../../database/entities/alert.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { StudentTransportEntity } from '../../database/entities/student-transport.entity.js';
import { TripStopEventEntity } from '../../database/entities/trip-stop-event.entity.js';
import { TripEntity } from '../../database/entities/trip.entity.js';
import { VehicleDeviceEntity } from '../../database/entities/vehicle-device.entity.js';
import { VehicleLiveStatusEntity } from '../../database/entities/vehicle-live-status.entity.js';
import { VehicleEntity } from '../../database/entities/vehicle.entity.js';
import { DashboardController } from './dashboard.controller.js';
import { DASHBOARD_STORE } from './persistence/dashboard.store.js';
import { TypeOrmDashboardStore } from './persistence/typeorm-dashboard.store.js';
import { DashboardService } from './services/dashboard.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SchoolEntity,
      VehicleEntity,
      VehicleLiveStatusEntity,
      VehicleDeviceEntity,
      TripEntity,
      TripStopEventEntity,
      AlertEntity,
      StudentTransportEntity,
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService, { provide: DASHBOARD_STORE, useClass: TypeOrmDashboardStore }],
})
export class DashboardModule {}
