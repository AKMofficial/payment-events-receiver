import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Identifier, type PaymentEvent } from './payment-event.js';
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

  @Get('payments/:payment_id')
  async find(@Param('payment_id') id: string) {
    // Ids that no event can carry belong to no payment, and PostgreSQL would refuse some of them.
    const payment = Identifier.safeParse(id).success ? await this.payments.find(id) : null;
    if (!payment) throw new NotFoundException('Unknown payment');
    return payment;
  }
}
