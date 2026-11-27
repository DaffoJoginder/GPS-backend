import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OutboxEventEntity } from '../../../database/entities/outbox-event.entity.js';
import { EventsModule } from '../../../infra/events/events.module.js';
import { OutboxController } from './outbox.controller.js';
import { OUTBOX_STORE } from './persistence/outbox.store.js';
import { TypeOrmOutboxStore } from './persistence/typeorm-outbox.store.js';
import { OutboxService } from './services/outbox.service.js';

@Module({
  imports: [EventsModule, TypeOrmModule.forFeature([OutboxEventEntity])],
  controllers: [OutboxController],
  providers: [OutboxService, { provide: OUTBOX_STORE, useClass: TypeOrmOutboxStore }],
  exports: [OutboxService],
})
export class OutboxModule {}
