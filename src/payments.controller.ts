import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SignatureGuard } from './signature.guard.js';

@Controller()
export class PaymentsController {
  @Post('webhooks/payments')
  @HttpCode(200)
  @UseGuards(SignatureGuard)
  receive() {
    return { received: true };
  }
}
