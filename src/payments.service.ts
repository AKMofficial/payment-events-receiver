import { Injectable, Logger } from '@nestjs/common';
import { Database } from './database.js';
import { isKnownType, KNOWN_TYPES, type PaymentEvent } from './payment-event.js';
import { type KnownEvent, paymentState } from './payment-state.js';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(private readonly database: Database) {}

  async record({ id, type, created_at, data }: PaymentEvent): Promise<void> {
    // The primary key decides, not a SELECT: two instances can receive the same event at once.
    const { rowCount } = await this.database.query(
      `INSERT INTO payment_events (id, type, created_at, payment_id, amount, currency)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [id, type, created_at, data.payment_id, data.amount, data.currency],
    );

    const entry = { event_id: id, event_type: type, payment_id: data.payment_id };
    if (rowCount === 0) this.logger.log('duplicate event ignored', entry);
    else if (isKnownType(type)) this.logger.log('event accepted', entry);
    else this.logger.warn('unknown event type stored, without effect', entry);
  }

  async find(payment_id: string) {
    const { rows } = await this.database.query<KnownEvent>(
      `SELECT id, type, created_at, amount, currency
       FROM payment_events
       WHERE payment_id = $1 AND type = ANY ($2)`,
      [payment_id, KNOWN_TYPES],
    );
    const state = paymentState(rows);
    return state && { payment_id, ...state };
  }
}
