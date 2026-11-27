import { Module } from '@nestjs/common';
import { EVENT_BUS } from './event-bus.port.js';
import { ValkeyStreamsEventBus } from './valkey-streams.event-bus.js';

@Module({
  providers: [{ provide: EVENT_BUS, useClass: ValkeyStreamsEventBus }],
  exports: [EVENT_BUS],
})
export class EventsModule {}
