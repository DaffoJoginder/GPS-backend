import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TRANSPORT_ENTITIES } from '../../database/entities/index.js';
import { SchoolHolidayEntity } from '../../database/entities/school-holiday.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { VehicleStaffEntity } from '../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../database/entities/vehicle.entity.js';
import { StudentEntity } from '../../database/entities/student.entity.js';
import { StudentTransportEntity } from '../../database/entities/student-transport.entity.js';
import { GeofencesController } from './geofences.controller.js';
import { RoutesController } from './routes.controller.js';
import { StopsController } from './stops.controller.js';
import { TripsController } from './trips.controller.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TRANSPORT_STORE } from './persistence/transport.store.js';
import { TypeOrmTransportStore } from './persistence/typeorm-transport.store.js';
import { GeofencesService } from './services/geofences.service.js';
import { RoutesService } from './services/routes.service.js';
import { StopsService } from './services/stops.service.js';
import { TransportBootstrapService } from './services/transport-bootstrap.service.js';
import { TripSchedulerService } from './services/trip-scheduler.service.js';
import { TripsService } from './services/trips.service.js';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      ...TRANSPORT_ENTITIES,
      SchoolEntity,
      SchoolHolidayEntity,
      VehicleEntity,
      VehicleStaffEntity,
      UserEntity,
      StudentEntity,
      StudentTransportEntity,
    ]),
  ],
  controllers: [StopsController, RoutesController, TripsController, GeofencesController],
  providers: [
    StopsService,
    RoutesService,
    TripsService,
    GeofencesService,
    TripSchedulerService,
    TransportBootstrapService,
    { provide: TRANSPORT_STORE, useClass: TypeOrmTransportStore },
  ],
  exports: [TripsService, TripSchedulerService],
})
export class TransportModule {}
