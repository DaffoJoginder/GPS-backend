import { Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { RedisService } from '../common/redis/redis.service.js';
import { assertCanJoinRoom } from './room.util.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.js';
import { SocketAuthService } from '../modules/tracking/services/socket-auth.service.js';
import { TrackingService } from '../modules/tracking/services/tracking.service.js';

@Public()
@WebSocketGateway({ namespace: '/tracking', cors: { origin: true, credentials: true } })
export class TrackingGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TrackingGateway.name);
  private subscriber: Redis | null = null;
  private rbacSub: Redis | null = null;

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    private readonly auth: SocketAuthService,
    private readonly tracking: TrackingService,
  ) {}

  async onModuleInit() {
    const opts = {
      host: this.config.get<string>('redis.host') ?? 'localhost',
      port: this.config.get<number>('redis.port') ?? 6379,
      password: this.config.get<string>('redis.password') || undefined,
      maxRetriesPerRequest: 1,
    };

    try {
      this.subscriber = new Redis(opts);
      await this.subscriber.psubscribe('live:*');
      this.subscriber.on('pmessage', (_pattern, _channel, raw) => {
        try {
          const event = JSON.parse(raw) as { type?: string; rooms?: string[]; data?: unknown };
          if (!event.type || !event.rooms) return;
          for (const room of event.rooms) {
            this.server.to(room).emit(event.type, event.data);
          }
        } catch {
          /* ignore */
        }
      });
    } catch (error) {
      this.logger.warn(`live subscribe failed: ${(error as Error).message}`);
    }

    try {
      this.rbacSub = this.redis.client.duplicate();
      await this.rbacSub.subscribe('rbac.events');
      this.rbacSub.on('message', (_channel: string, raw: string) => {
        try {
          const event = JSON.parse(raw) as { type?: string; userId?: string };
          if (event.type === 'user.deactivated.v1' && event.userId) this.disconnectUser(event.userId);
        } catch {
          /* ignore */
        }
      });
    } catch (error) {
      this.logger.warn(`rbac event subscribe failed: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy() {
    this.subscriber?.disconnect();
    this.rbacSub?.disconnect();
  }

  disconnectUser(userId: string): void {
    if (!this.server) return;
    for (const socket of this.server.sockets.sockets.values()) {
      const actor = socket.data.user as AuthenticatedUser | undefined;
      if (actor?.userId === userId) socket.disconnect(true);
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    const actor = await this.auth.fromCookieHeader(client.handshake.headers.cookie);
    if (!actor) {
      client.emit('error', { code: 'UNAUTHENTICATED' });
      client.disconnect(true);
      return;
    }
    client.data.user = actor;
    this.logger.debug(`connected: ${client.id} user=${actor.userId}`);
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`disconnected: ${client.id}`);
  }

  @SubscribeMessage('join')
  async handleJoin(@ConnectedSocket() client: Socket, @MessageBody() body: { room: string }): Promise<void> {
    const actor = client.data.user as AuthenticatedUser | undefined;
    if (!actor) {
      client.emit('error', { code: 'UNAUTHENTICATED' });
      return;
    }

    try {
      const ctx = body.room.startsWith('route:')
        ? await this.tracking.parentRouteContext(actor, body.room.slice('route:'.length))
        : {};
      const { kind, id } = assertCanJoinRoom(actor, body.room, ctx);
      if (kind === 'org' && id !== actor.organizationId) {
        throw new Error('org mismatch');
      }
      if (kind === 'vehicle') {
        await this.tracking.vehicleLive(id, actor);
      }
      void client.join(body.room);
      client.emit('joined', { room: `${kind}:${id}` });
    } catch {
      this.logger.warn(`room join rejected user=${actor.userId} room=${body.room}`);
      client.emit('error', { code: 'ROOM_ACCESS_DENIED', room: body.room });
    }
  }
}
