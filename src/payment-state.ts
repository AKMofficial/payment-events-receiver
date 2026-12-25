import type { KNOWN_TYPES } from './payment-event.js';

export interface KnownEvent {
  id: string;
  type: (typeof KNOWN_TYPES)[number];
  created_at: Date;
  amount: number;
  currency: string;
}

/** Works out the state from the set of events, so the order of arrival cannot change the answer. */
export function paymentState(events: KnownEvent[]) {
  // Time and id only choose between two events of the same type; ids are unique, so no tie is left.
  const sorted = events.toSorted(
    (a, b) => a.created_at.getTime() - b.created_at.getTime() || (a.id < b.id ? -1 : 1),
  );
  const last = (type: KnownEvent['type']) => sorted.findLast((event) => event.type === type);

  // Paid beats failed, because a failed payment can be tried again.
  const payment = last('payment.paid') ?? last('payment.failed') ?? last('payment.created');
  const source = payment ?? last('payment.refunded');
  if (!source) return null;

  // Null while only refunds have arrived: a refund carries its own amount, not the payment's.
  const amount = payment?.amount ?? null;
  const refunds = events.filter((event) => event.type === 'payment.refunded');
  const refunded = refunds.reduce((sum, refund) => sum + refund.amount, 0);

  let status: 'created' | 'paid' | 'failed' | 'partially_refunded' | 'refunded';
  if (refunded > 0 && amount !== null && refunded >= amount) status = 'refunded';
  else if (refunded > 0) status = 'partially_refunded';
  // A refund proves that the payment was paid, even when that event never arrived.
  else if (payment?.type === 'payment.paid' || refunds.length > 0) status = 'paid';
  else if (payment?.type === 'payment.failed') status = 'failed';
  else status = 'created';

  return { status, amount, refunded_amount: refunded, currency: source.currency };
}
