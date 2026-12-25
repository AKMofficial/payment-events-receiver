import { execFile } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Config } from '../src/config.js';
import { startPostgres } from './postgres.js';

// SERVICE_URL=https://... WEBHOOK_SECRET=... pnpm test sends the same requests to a deployed service.
const live = process.env.SERVICE_URL?.replace(/\/$/, '');
const WEBHOOK_SECRET = (live && process.env.WEBHOOK_SECRET) || 'whsec_test';

// Two instances on one database, as on Cloud Run.
let serviceA: string;
let serviceB: string;
let db: Client;
const cleanup: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  if (live) {
    serviceA = serviceB = live;
    return;
  }
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    const postgres = await startPostgres();
    cleanup.push(postgres.stop);
    databaseUrl = postgres.url;
  }
  await Promise.all([migrate(databaseUrl), migrate(databaseUrl)]);

  // One connection, not a Pool: pool.end() returns before its connections are closed.
  db = new Client(databaseUrl);
  await db.connect();
  cleanup.push(() => db.end());

  const url = new URL(databaseUrl);
  url.searchParams.set('application_name', 'under-test');
  serviceA = await startService(url.href);
  serviceB = await startService(url.href);
}, 60_000);

afterAll(async () => {
  for (const step of cleanup.reverse()) await step();
});

/** Runs the migration as its own process, as the deployment does. */
const migrate = (DATABASE_URL: string) =>
  promisify(execFile)(process.execPath, ['src/migrate.ts'], { env: { DATABASE_URL } });

async function startService(DATABASE_URL: string): Promise<string> {
  process.env.NEST_LOG_LEVEL = 'fatal';
  const app = await createApp(Config.parse({ DATABASE_URL, WEBHOOK_SECRET }));
  await app.listen(0, '127.0.0.1');
  cleanup.push(() => app.close());
  return app.getUrl();
}

const newId = (prefix: string) => `${prefix}_${randomUUID()}`;
const sign = (body: string) => createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');

/** Every event has the same created_at, so no test can pass by sorting on it. */
function event(type: string, payment_id: string, amount = 15075, id = newId('evt')) {
  const created_at = '2026-12-22T10:15:30.000Z';
  return { id, type: `payment.${type}`, created_at, data: { payment_id, amount, currency: 'SAR' } };
}

async function send(event: unknown, { signature = '', to = serviceA } = {}): Promise<number> {
  const body = typeof event === 'string' ? event : JSON.stringify(event);
  const headers = { 'content-type': 'application/json', 'x-signature': signature || sign(body) };
  return (await fetch(`${to}/webhooks/payments`, { method: 'POST', headers, body })).status;
}

/** The payment, or the status code when there is none. */
async function payment(id: string, from = serviceA): Promise<unknown> {
  const response = await fetch(`${from}/payments/${id}`);
  return response.ok ? response.json() : response.status;
}

test.skipIf(live)('accepts a signature made by openssl and shows the payment', async () => {
  const body =
    '{"id":"evt_example","type":"payment.created","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"pay_example","amount":12550,"currency":"SAR"}}';
  const signature = '619748256dc43836b50647f10b77cd1d4177b68522b5e7a67bbb5a7f5af476b0';
  expect(await send(body, { signature })).toBe(200);
  expect(await payment('pay_example')).toEqual({
    payment_id: 'pay_example',
    status: 'created',
    amount: 12550,
    refunded_amount: 0,
    currency: 'SAR',
  });
});

test('verifies the bytes as sent, not the parsed JSON', async () => {
  const id = newId('دفعة');
  const body = JSON.stringify(event('paid', id), null, 2).replace('15075', '15075.0');
  expect(await send(body)).toBe(200);
  expect(await payment(encodeURIComponent(id))).toMatchObject({ status: 'paid', amount: 15075 });
});

test('accepts a signed event sent as text or as a form', async () => {
  const body = JSON.stringify(event('paid', newId('pay')));
  for (const type of ['text/plain', 'application/x-www-form-urlencoded']) {
    const headers = { 'content-type': type, 'x-signature': sign(body) };
    const response = await fetch(`${serviceA}/webhooks/payments`, {
      method: 'POST',
      headers,
      body,
    });
    expect(response.status, type).toBe(200);
    expect(await response.json()).toEqual({ received: true });
  }
});

test('refuses a body over 100 kB with 413', async () => {
  expect(await send('x'.repeat(100 * 1024))).toBe(400);
  expect(await send('x'.repeat(100 * 1024 + 1))).toBe(413);
});

describe('refuses with 401 and stores nothing: a signature', () => {
  test.each<[string, (body: string) => string]>([
    ['that is too short', () => 'abc'],
    ['of 64 characters but more bytes', () => 'é'.repeat(64)],
    ['of another body', (body) => sign(`${body} `)],
    ['in capitals', (body) => sign(body).toUpperCase()],
    ['with a prefix', (body) => `sha256=${sign(body)}`],
    ['with garbage after it', (body) => `${sign(body)}zz`],
  ])('%s', async (_, forge) => {
    const id = newId('pay');
    const body = JSON.stringify(event('paid', id));
    expect(await send(body, { signature: forge(body) })).toBe(401);
    expect(await payment(id)).toBe(404);
  });

  test('that is wrong, even when the body is not JSON', async () => {
    expect(await send('{"id":', { signature: sign('') })).toBe(401);
  });

  test('that is missing', async () => {
    const response = await fetch(`${serviceA}/webhooks/payments`, { method: 'POST' });
    expect(response.status).toBe(401);
  });
});

describe('refuses with 400 a signed body that is not an event', () => {
  const valid = event('paid', newId('pay'));
  const data = (change: object) => ({ ...valid, data: { ...valid.data, ...change } });
  test.each([
    ['broken JSON', '{"id":'],
    ['null', 'null'],
    ['no id', { ...valid, id: undefined }],
    ['an empty id', { ...valid, id: '' }],
    ['an id PostgreSQL cannot store', { ...valid, id: 'evt_\0' }],
    ['an id that is not well-formed text', { ...valid, id: 'evt_\ud800' }],
    ['an id too long to index', { ...valid, id: 'x'.repeat(256) }],
    ['no type', { ...valid, type: undefined }],
    ['a type PostgreSQL cannot store', { ...valid, type: 'payment.\0' }],
    ['no time', { ...valid, created_at: undefined }],
    ['30 February', { ...valid, created_at: '2026-02-30T10:15:30.000Z' }],
    ['no data', { ...valid, data: undefined }],
    ['no payment_id', data({ payment_id: undefined })],
    ['a payment_id PostgreSQL cannot store', data({ payment_id: 'pay_\0' })],
    ['no amount', data({ amount: undefined })],
    ['an amount in text', data({ amount: '15075' })],
    ['a fraction', data({ amount: 150.75 })],
    ['a negative amount', data({ amount: -1 })],
    ['an amount JSON cannot hold exactly', data({ amount: 2 ** 53 })],
    ['no currency', data({ currency: undefined })],
    ['a currency in small letters', data({ currency: 'sar' })],
  ])('%s', async (_, body) => {
    expect(await send(body)).toBe(400);
  });
});

test('accepts what the provider may add later', async () => {
  const id = newId('pay');
  const paid = event('paid', id);
  expect(await send({ ...paid, livemode: true, data: { ...paid.data, fee: 1 } })).toBe(200);
  const before = await payment(id);
  expect(await send(event('disputed', id, 1))).toBe(200);
  expect(await send({ ...event('verified', id), data: { code: 'x' } })).toBe(200);
  expect(await send({ ...event('settled', id), data: [] })).toBe(200);
  expect(await payment(id)).toEqual(before);
});

test.skipIf(live)('stores an unknown event type, and does not guess a state from it', async () => {
  const disputed = event('disputed', newId('pay'));
  expect(await send(disputed)).toBe(200);
  expect(await payment(disputed.data.payment_id)).toBe(404);
  const { rowCount } = await db.query('SELECT 1 FROM payment_events WHERE id = $1', [disputed.id]);
  expect(rowCount).toBe(1);
});

test('keeps the first body when an event id is used again', async () => {
  const id = newId('pay');
  const original = event('failed', id, 100);
  expect(await send(original)).toBe(200);
  const other = newId('pay');
  expect(await send(event('paid', other, 999, original.id))).toBe(200);
  expect(await payment(id)).toMatchObject({ status: 'failed', amount: 100 });
  expect(await payment(other)).toBe(404);
});

test('keeps an amount above 32 bits exact, and its currency', async () => {
  const paid = event('paid', newId('pay'), 3_000_000_000);
  paid.data.currency = 'USD';
  expect(await send(paid)).toBe(200);
  expect(await payment(paid.data.payment_id)).toMatchObject({
    amount: 3_000_000_000,
    currency: 'USD',
  });
});

test('of two paid events the later one counts, whichever arrives last', async () => {
  const id = newId('pay');
  // One millisecond later, in another time zone. Its id sorts first, so only the time can decide.
  const later = event('paid', id, 0, newId('a'));
  later.created_at = '2026-12-22T07:15:30.001-03:00';
  expect(await send(later)).toBe(200);
  expect(await send(event('paid', id, 100))).toBe(200);
  expect(await payment(id)).toMatchObject({ status: 'paid', amount: 0 });
});

test.each([
  ['with a null byte', '%00'],
  ['with broken encoding', '%E0%A4%A'],
  ['longer than an event can carry', 'x'.repeat(256)],
])('answers 404 for a payment id %s', async (_, id) => {
  expect(await payment(id)).toBe(404);
});

test('finds a payment by the longest id that an event can carry', async () => {
  // 255 characters, but 469 in the units that a URL router counts.
  const id = `${newId('pay')}/${'😀'.repeat(214)}`;
  expect(await send(event('paid', id))).toBe(200);
  expect(await payment(encodeURIComponent(id))).toMatchObject({ payment_id: id, status: 'paid' });
});

test('any order of arrival, every event delivered twice, ends in the same state', async () => {
  const history: [string, number][] = [
    ['created', 20000], // not the paid amount, so that losing the paid event shows
    ['failed', 20000],
    ['paid', 15075],
    ['refunded', 5000],
    ['refunded', 10075],
  ];
  const answers = await Promise.all(
    permutations(history).map(async (order) => {
      const id = newId('pay');
      for (const [type, amount] of order) {
        const delivery = event(type, id, amount);
        expect(await send(delivery)).toBe(200);
        expect(await send(delivery)).toBe(200);
      }
      return payment(id);
    }),
  );
  expect(answers).toHaveLength(120);
  for (const answer of answers) {
    expect(answer).toMatchObject({ status: 'refunded', amount: 15075, refunded_amount: 15075 });
  }
});

function permutations<T>(list: T[]): T[][] {
  if (list.length < 2) return [list];
  return list.flatMap((item, index) =>
    permutations(list.toSpliced(index, 1)).map((rest) => [item, ...rest]),
  );
}

test('copies of one refund that reach two instances together count once', async () => {
  // One round is not enough: the second instance still has to connect, so it arrives too late to race.
  for (let round = 0; round < 10; round++) {
    const id = newId('pay');
    const refund = event('refunded', id, 5000);
    const answers = await Promise.all([send(refund), send(refund, { to: serviceB })]);
    expect(answers).toEqual([200, 200]);
    expect(await payment(id)).toMatchObject({ amount: null, refunded_amount: 5000 });
  }
});

test('different refunds that reach two instances together all count', async () => {
  const id = newId('pay');
  const refunds = Array.from({ length: 20 }, () => event('refunded', id, 100));
  await Promise.all(
    refunds.map(async (refund, index) => {
      expect(await send(refund, { to: index % 2 ? serviceA : serviceB })).toBe(200);
    }),
  );
  expect(await payment(id)).toMatchObject({ status: 'partially_refunded', refunded_amount: 2000 });
});

describe.skipIf(live)('when the database fails', () => {
  test('answers 500 every time, so that the provider sends the event again', async () => {
    const to = await startService('postgresql://nobody@127.0.0.1:1/none');
    const paid = event('paid', newId('pay'));
    expect(await send(paid, { to })).toBe(500);
    expect(await send(paid, { to })).toBe(500);
    expect(await payment(paid.data.payment_id, to)).toBe(500);
  });

  test('keeps running after losing its idle connections', async () => {
    expect(await send(event('paid', newId('pay')))).toBe(200);
    const { rowCount } = await db.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'under-test'`,
    );
    expect(rowCount).toBeGreaterThan(0);
    await vi.waitFor(async () => expect(await send(event('paid', newId('pay')))).toBe(200));
  });
});
