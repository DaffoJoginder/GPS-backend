import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ACCESS_ENTITIES,
  AUTH_ENTITIES,
  FLEET_ENTITIES,
  NOTIFICATION_ENTITIES,
  STUDENT_ENTITIES,
  TRANSPORT_ENTITIES,
} from '../../database/entities/index.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationPreferencesController } from './notification-preferences.controller.js';
import { NotificationTemplatesController } from './notification-templates.controller.js';
import { NotificationsController } from './notifications.controller.js';
import { PushTokensController } from './push-tokens.controller.js';
import { SmsWebhookController } from './sms-webhook.controller.js';
import { NOTIFICATIONS_STORE } from './persistence/notifications.store.js';
import { TypeOrmNotificationsStore } from './persistence/typeorm-notifications.store.js';
import { NotificationDispatcherService } from './services/notification-dispatcher.service.js';
import { NotificationPreferencesService } from './services/notification-preferences.service.js';
import { NotificationProvidersService } from './services/notification-providers.service.js';
import { NotificationQueueService } from './services/notification-queue.service.js';
import { NotificationTemplatesService } from './services/notification-templates.service.js';
import { NotificationWorkerService } from './services/notification-worker.service.js';
import { NotificationsBootstrapService } from './services/notifications-bootstrap.service.js';
import { NotificationsService } from './services/notifications.service.js';
import { PushTokensService } from './services/push-tokens.service.js';
import { SmsWebhookService } from './services/sms-webhook.service.js';
import { TripNotificationsService } from './services/trip-notifications.service.js';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([
      ...NOTIFICATION_ENTITIES,
      ...AUTH_ENTITIES,
      ...ACCESS_ENTITIES,
      ...FLEET_ENTITIES,
      ...STUDENT_ENTITIES,
      ...TRANSPORT_ENTITIES,
    ]),
  ],
  controllers: [
    NotificationsController,
    PushTokensController,
    NotificationPreferencesController,
    NotificationTemplatesController,
    SmsWebhookController,
  ],
  providers: [
    { provide: NOTIFICATIONS_STORE, useClass: TypeOrmNotificationsStore },
    NotificationsService,
    PushTokensService,
    NotificationPreferencesService,
    NotificationTemplatesService,
    SmsWebhookService,
    NotificationQueueService,
    NotificationProvidersService,
    NotificationDispatcherService,
    NotificationWorkerService,
    NotificationsBootstrapService,
    TripNotificationsService,
  ],
  exports: [NotificationDispatcherService, TripNotificationsService, NotificationsService],
})
export class NotificationsModule {}
