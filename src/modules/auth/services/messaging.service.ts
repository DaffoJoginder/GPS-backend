import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Console SMS/email until a real provider is wired (SMS_PROVIDER / MAIL_PROVIDER). */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);
  private readonly webOrigin: string;

  constructor(config: ConfigService) {
    const origins = config.get<string[]>('app.corsOrigins') ?? ['http://localhost:3000'];
    this.webOrigin = origins[0] ?? 'http://localhost:3000';
  }

  sendOtp(phone: string, code: string) {
    this.logger.log(`[SMS] OTP for ${phone}: ${code} (expires in 5 minutes)`);
  }

  sendPasswordReset(to: string, token: string) {
    const url = `${this.webOrigin}/reset-password?token=${encodeURIComponent(token)}`;
    this.logger.log(`[MAIL/SMS] Password reset for ${to}: ${url}`);
  }

  sendInvite(to: string, token: string) {
    const url = `${this.webOrigin}/accept-invite?token=${encodeURIComponent(token)}`;
    this.logger.log(`[MAIL] Invite for ${to}: ${url}`);
  }

  sendTemporaryPassword(to: string, password: string) {
    this.logger.log(`[MAIL] Temporary password for ${to}: ${password}`);
  }
}
