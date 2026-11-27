import { Body, Controller, Headers, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CommonErrorCodes } from '../../common/constants/error-codes.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { AppError } from '../../common/errors/app.error.js';

/** BIL-11 (P2) — Razorpay / Stripe events, signature-verified and idempotent by provider event id. */
@Controller('webhooks/payments')
export class PaymentWebhookController {
  @Public()
  @Post(':provider')
  @HttpCode(HttpStatus.NOT_IMPLEMENTED)
  handle(
    @Param('provider') _provider: string,
    @Body() _payload: unknown,
    @Headers('x-razorpay-signature') _razorpay?: string,
    @Headers('stripe-signature') _stripe?: string,
  ) {
    throw new AppError(
      CommonErrorCodes.NOT_IMPLEMENTED,
      'Payment webhooks are not connected yet.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }
}
