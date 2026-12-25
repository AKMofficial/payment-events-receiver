import { z } from 'zod';

export const Config = z.object({
  DATABASE_URL: z.string().min(1),
  // With an empty secret anyone could sign, and with a trailing line break no signature would match.
  WEBHOOK_SECRET: z.string().regex(/^\S+$/, 'must be set, without spaces or line breaks'),
  PORT: z.coerce.number().int().positive().default(8080),
});
export type Config = z.infer<typeof Config>;

export const CONFIG = Symbol('CONFIG');
