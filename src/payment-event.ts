import { z } from 'zod';

/** The event types that decide the state of a payment. */
export const KNOWN_TYPES = [
  'payment.created',
  'payment.paid',
  'payment.failed',
  'payment.refunded',
] as const;
export const isKnownType = (type: string) => KNOWN_TYPES.some((known) => known === type);

/** Text that PostgreSQL stores unchanged, in a column with an index. */
export const Identifier = z
  .string()
  .min(1)
  .max(255)
  .refine((text) => text.isWellFormed() && !text.includes('\0'), 'has a null or broken character');
const Amount = z.int().nonnegative();
const Currency = z.string().regex(/^[A-Z]{3}$/);

/**
 * The provider may add types and fields. Unknown fields are dropped, and an unknown type is accepted
 * with whatever we recognise in its data. A known type must be complete.
 */
export const PaymentEvent = z
  .object({
    id: Identifier,
    type: Identifier,
    created_at: z.iso.datetime({ offset: true }).transform((text) => new Date(text)),
    data: z
      .object({
        payment_id: Identifier.nullable().catch(null),
        amount: Amount.nullable().catch(null),
        currency: Currency.nullable().catch(null),
      })
      .catch({ payment_id: null, amount: null, currency: null }),
  })
  .superRefine(({ type, data }, context) => {
    if (!isKnownType(type)) return;
    for (const [field, value] of Object.entries(data)) {
      if (value !== null) continue;
      context.addIssue({ code: 'custom', path: ['data', field], message: 'missing or not valid' });
    }
  });
export type PaymentEvent = z.infer<typeof PaymentEvent>;
