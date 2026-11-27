import { Body, Controller, Headers, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator.js';
import { SmsWebhookService } from './services/sms-webhook.service.js';

/** POST /webhooks/sms/:provider — authenticated by the provider's request signature, not a user token. */
@Controller('webhooks/sms')
export class SmsWebhookController {
  constructor(private readonly webhook: SmsWebhookService) {}

  @Public()
  @Post(':provider')
  @HttpCode(HttpStatus.OK)
  handle(
    @Param('provider') provider: string,
    @Body() payload: unknown,
    @Headers('x-webhook-signature') signature?: string,
  ) {
    return this.webhook.handle(provider, payload, signature);
  }
}
