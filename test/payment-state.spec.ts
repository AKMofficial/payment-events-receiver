import { expect, test } from 'vitest';
import { type KnownEvent, paymentState } from '../src/payment-state.js';

/** Events in the order given, one minute apart, unless a row says otherwise. */
function events(...list: [type: string, amount: number, minute?: number][]): KnownEvent[] {
  return list.map(([type, amount, minute], index) => ({
    id: `evt_${index}`,
    type: `payment.${type}` as KnownEvent['type'],
    created_at: new Date(Date.UTC(2026, 11, 22, 10, minute ?? index)),
    amount,
    currency: 'SAR',
  }));
}

test.each([
  ['failed', events(['created', 100], ['failed', 100]), 'failed', 100, 0],
  ['failed, then paid', events(['failed', 100], ['paid', 90]), 'paid', 90, 0],
  ['paid, then a late failed', events(['paid', 100], ['failed', 100]), 'paid', 100, 0],
  ['failed, then refund', events(['failed', 100], ['refunded', 100]), 'refunded', 100, 100],
  ['two paid at one time', events(['paid', 90, 1], ['paid', 100, 1]), 'paid', 100, 0],
  ['refunded in part', events(['paid', 100], ['refunded', 99]), 'partially_refunded', 100, 99],
  ['refunded too much', events(['paid', 100], ['refunded', 101]), 'refunded', 100, 101],
  ['refund, paid missing', events(['created', 100], ['refunded', 100]), 'refunded', 100, 100],
  ['only a refund', events(['refunded', 40]), 'partially_refunded', null, 40],
  ['amount of zero', events(['created', 0], ['paid', 0]), 'paid', 0, 0],
  ['refund of zero', events(['created', 100], ['refunded', 0]), 'paid', 100, 0],
])('%s', (_, list, status, amount, refunded_amount) => {
  const expected = { status, amount, refunded_amount, currency: 'SAR' };
  expect(paymentState(list)).toEqual(expected);
  expect(paymentState(list.toReversed())).toEqual(expected);
});

test('takes the amount and the currency from the same event', () => {
  const list = events(['created', 100], ['paid', 90]);
  list[0]!.currency = 'USD';
  expect(paymentState(list)).toMatchObject({ amount: 90, currency: 'SAR' });
});
