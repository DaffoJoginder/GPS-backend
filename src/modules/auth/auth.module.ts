import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AUTH_ENTITIES, PLATFORM_ENTITIES } from '../../database/entities/index.js';
import { AccessModule } from '../access/access.module.js';
import { AuthController } from './auth.controller.js';
import { PlatformAuthController } from './platform-auth.controller.js';
import { AUTH_STORE } from './persistence/auth.store.js';
import { TypeOrmAuthStore } from './persistence/typeorm-auth.store.js';
import { AuthBootstrapService } from './services/auth-bootstrap.service.js';
import { AuthService } from './services/auth.service.js';
import { LockoutService } from './services/lockout.service.js';
import { MessagingService } from './services/messaging.service.js';
import { OtpService } from './services/otp.service.js';
import { PasswordService } from './services/password.service.js';
import { SessionService } from './services/session.service.js';
import { TokenService } from './services/token.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [
    PassportModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([...AUTH_ENTITIES, ...PLATFORM_ENTITIES]),
    forwardRef(() => AccessModule),
  ],
  controllers: [AuthController, PlatformAuthController],
  providers: [
    AuthService,
    TokenService,
    PasswordService,
    OtpService,
    SessionService,
    LockoutService,
    MessagingService,
    AuthBootstrapService,
    JwtStrategy,
    { provide: AUTH_STORE, useClass: TypeOrmAuthStore },
  ],
  exports: [TokenService, PasswordService, MessagingService, SessionService, AUTH_STORE],
})
export class AuthModule {}
