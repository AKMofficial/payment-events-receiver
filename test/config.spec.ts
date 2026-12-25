import { expect, test } from 'vitest';
import { Config } from '../src/config.js';

test.each(['', 'whsec\n', undefined])('refuses to start with the secret %j', (WEBHOOK_SECRET) => {
  const settings = { DATABASE_URL: 'postgresql://localhost/payments', WEBHOOK_SECRET };
  expect(Config.safeParse(settings).success).toBe(false);
});
