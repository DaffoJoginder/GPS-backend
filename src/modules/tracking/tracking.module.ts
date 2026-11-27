import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AUTH_ENTITIES,
  FLEET_ENTITIES,
  PLATFORM_ENTITIES,
  STUDENT_ENTITIES,
  TRACKING_ENTITIES,
  TRANSPORT_ENTITIES,
} from '../../database/entities/index.js';
import { AlertRuleEntity } from '../../database/entities/alert-rule.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccessModule } from '../access/access.module.js';
import { AlertsModule } from '../alerts/alerts.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TrackingGateway } from '../../realtime/tracking.gateway.js';
import { TelemetryBootstrapService } from '../../workers/telemetry/telemetry-bootstrap.service.js';
import { TelemetryConsumerService } from '../../workers/telemetry/telemetry-consumer.service.js';
import { TripHandoffService } from '../../workers/telemetry/services/trip-handoff.service.js';
import { TELEMETRY_STORE } from '../../workers/telemetry/persistence/telemetry.store.js';
import { TypeOrmTelemetryStore } from '../../workers/telemetry/persistence/typeorm-telemetry.store.js';
import { TRACKING_STORE } from './persistence/tracking.store.js';
import { TypeOrmTrackingStore } from './persistence/typeorm-tracking.store.js';
import { TrackingController } from './tracking.controller.js';
import { SocketAuthService } from './services/socket-auth.service.js';
import { TrackingService } from './services/tracking.service.js';

@Module({
  imports: [
    AuthModule,
    AccessModule,
    AlertsModule,
    NotificationsModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      ...TRACKING_ENTITIES,
      ...FLEET_ENTITIES,
      ...TRANSPORT_ENTITIES,
      ...STUDENT_ENTITIES,
      ...AUTH_ENTITIES,
      ...PLATFORM_ENTITIES,
      AlertRuleEntity,
    ]),
  ],
  controllers: [TrackingController],
  providers: [
    TrackingService,
    { provide: TRACKING_STORE, useClass: TypeOrmTrackingStore },
    { provide: TELEMETRY_STORE, useClass: TypeOrmTelemetryStore },
    SocketAuthService,
    TrackingGateway,
    TelemetryBootstrapService,
    TelemetryConsumerService,
    TripHandoffService,
  ],
})
export class TrackingModule {}
