import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { TripEntity } from '../../database/entities/trip.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { VehicleLiveStatusEntity } from '../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../database/entities/vehicle.entity.js';
import { AlertsModule } from '../alerts/alerts.module.js';
import { StudentsModule } from '../students/students.module.js';
import { TransportModule } from '../transport/transport.module.js';
import { FieldController } from './field.controller.js';
import { FIELD_STORE } from './persistence/field.store.js';
import { TypeOrmFieldStore } from './persistence/typeorm-field.store.js';
import { FieldBootstrapService } from './services/field-bootstrap.service.js';
import { FieldService } from './services/field.service.js';

@Module({
  imports: [
    TransportModule,
    StudentsModule,
    AlertsModule,
    TypeOrmModule.forFeature([TripEntity, VehicleStaffEntity, SchoolEntity, VehicleLiveStatusEntity, VehicleEntity, UserEntity]),
  ],
  controllers: [FieldController],
  providers: [FieldService, FieldBootstrapService, { provide: FIELD_STORE, useClass: TypeOrmFieldStore }],
})
export class FieldModule {}
