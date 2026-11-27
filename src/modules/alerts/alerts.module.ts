import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ACCESS_ENTITIES,
  ALERT_ENTITIES,
  AUTH_ENTITIES,
  FLEET_ENTITIES,
  PLATFORM_ENTITIES,
  STUDENT_ENTITIES,
  TRACKING_ENTITIES,
  TRANSPORT_ENTITIES,
} from '../../database/entities/index.js';
import { AlertEngineService } from '../../workers/telemetry/pipeline/alert-engine.service.js';
import { TELEMETRY_STORE } from '../../workers/telemetry/persistence/telemetry.store.js';
import { TypeOrmTelemetryStore } from '../../workers/telemetry/persistence/typeorm-telemetry.store.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AlertRulesController } from './alert-rules.controller.js';
import { AlertsController } from './alerts.controller.js';
import { ALERTS_STORE } from './persistence/alerts.store.js';
import { TypeOrmAlertsStore } from './persistence/typeorm-alerts.store.js';
import { AlertRulesService } from './services/alert-rules.service.js';
import { AlertsBootstrapService } from './services/alerts-bootstrap.service.js';
import { AlertsService } from './services/alerts.service.js';

@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      ...ALERT_ENTITIES,
      ...AUTH_ENTITIES,
      ...ACCESS_ENTITIES,
      ...FLEET_ENTITIES,
      ...PLATFORM_ENTITIES,
      ...STUDENT_ENTITIES,
      ...TRACKING_ENTITIES,
      ...TRANSPORT_ENTITIES,
    ]),
  ],
  controllers: [AlertsController, AlertRulesController],
  providers: [
    AlertsService,
    AlertRulesService,
    AlertsBootstrapService,
    AlertEngineService,
    { provide: ALERTS_STORE, useClass: TypeOrmAlertsStore },
    { provide: TELEMETRY_STORE, useClass: TypeOrmTelemetryStore },
  ],
  exports: [AlertsService, AlertEngineService],
})
export class AlertsModule {}
