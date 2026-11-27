import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import configuration from './config/configuration.js';
import { envValidationSchema } from './config/env.validation.js';
import { buildTypeOrmOptions } from './config/typeorm.config.js';
import { IndustryModuleGuard } from './common/guards/industry-module.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from './common/guards/permissions.guard.js';
import { AuditLogInterceptor } from './common/interceptors/audit-log.interceptor.js';
import { SiteAliasInterceptor } from './common/interceptors/site-alias.interceptor.js';
import { TenantContextInterceptor } from './common/interceptors/tenant-context.interceptor.js';
import { RedisModule } from './common/redis/redis.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { SchoolsModule } from './modules/schools/schools.module.js';
import { FleetModule } from './modules/fleet/fleet.module.js';
import { TransportModule } from './modules/transport/transport.module.js';
import { StudentsModule } from './modules/students/students.module.js';
import { TrackingModule } from './modules/tracking/tracking.module.js';
import { AlertsModule } from './modules/alerts/alerts.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ParentModule } from './modules/parent/parent.module.js';
import { FieldModule } from './modules/field/field.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { SystemModule } from './modules/system/system.module.js';
import { IndustryModule } from './modules/industry/industry.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: buildTypeOrmOptions,
    }),
    // 10 login requests/min per IP is applied per-route; this is the global floor.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),

    RedisModule,
    SystemModule,
    BillingModule,
    AuthModule,
    PlatformModule,
    AccessModule,
    SchoolsModule,
    FleetModule,
    TransportModule,
    StudentsModule,
    TrackingModule,
    AlertsModule,
    NotificationsModule,
    ParentModule,
    FieldModule,
    DashboardModule,
    ReportsModule,
    IndustryModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: IndustryModuleGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: SiteAliasInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditLogInterceptor },
  ],
})
export class AppModule {}
