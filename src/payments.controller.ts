import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { PaymentEvent } from './payment-event.js';
import { PaymentEventPipe } from './payment-event.pipe.js';
import { SignatureGuard } from './signature.guard.js';

@Controller()
export class PaymentsController {
  @Post('webhooks/payments')
  @HttpCode(200)
  @UseGuards(SignatureGuard)
  receive(@Body(PaymentEventPipe) _event: PaymentEvent) {
    return { received: true };
  }
}
