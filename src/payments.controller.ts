import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { PaymentEvent } from './payment-event.js';
import { PaymentEventPipe } from './payment-event.pipe.js';
import { PaymentsService } from './payments.service.js';
import { SignatureGuard } from './signature.guard.js';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('webhooks/payments')
  @HttpCode(200)
  @UseGuards(SignatureGuard)
  async receive(@Body(PaymentEventPipe) event: PaymentEvent) {
    await this.payments.record(event);
    return { received: true };
  }
}
