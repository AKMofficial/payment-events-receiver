import { BadRequestException, Injectable, Logger, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { Identifier, PaymentEvent } from './payment-event.js';

/** Turns the signed bytes into an event, or answers 400 with the reasons. */
@Injectable()
export class PaymentEventPipe implements PipeTransform<Buffer | undefined, PaymentEvent> {
  private readonly logger = new Logger(PaymentEventPipe.name);

  transform(body: Buffer | undefined): PaymentEvent {
    let json: unknown;
    try {
      json = JSON.parse(String(body));
    } catch {
      return this.refuse(['body: not valid JSON']);
    }
    const event = PaymentEvent.safeParse(json);
    if (event.success) return event.data;

    const reasons = event.error.issues.map(
      ({ path, message }) => `${path.join('.') || 'body'}: ${message}`,
    );
    return this.refuse(reasons, z.object({ id: Identifier }).safeParse(json).data?.id);
  }

  /** The provider gives up on an event that we keep refusing, so the log must say which and why. */
  private refuse(reasons: string[], event_id?: string): never {
    this.logger.error('signed event refused', { event_id, reasons });
    throw new BadRequestException(reasons);
  }
}
