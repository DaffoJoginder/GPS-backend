import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertEntity } from '../../database/entities/alert.entity.js';
import { ReportExportJobEntity } from '../../database/entities/report-export-job.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { TripEntity } from '../../database/entities/trip.entity.js';
import { VehicleDailyDistanceEntity } from '../../database/entities/vehicle-daily-distance.entity.js';
import { VehicleStaffEntity } from '../../database/entities/vehicle-staff.entity.js';
import { ReportExportJob } from './jobs/report-export.job.js';
import { REPORTS_STORE } from './persistence/reports.store.js';
import { TypeOrmReportsStore } from './persistence/typeorm-reports.store.js';
import { ReportsController } from './reports.controller.js';
import { ReportExportService } from './services/report-export.service.js';
import { ReportsService } from './services/reports.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReportExportJobEntity,
      SchoolEntity,
      TripEntity,
      AlertEntity,
      VehicleDailyDistanceEntity,
      VehicleStaffEntity,
    ]),
  ],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    ReportExportService,
    ReportExportJob,
    { provide: REPORTS_STORE, useClass: TypeOrmReportsStore },
  ],
})
export class ReportsModule {}
