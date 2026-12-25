import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

/** A real PostgreSQL from npm, which is deleted when it stops. */
export async function startPostgres(): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = await freePort();
  const password = randomUUID();
  const databaseDir = await mkdtemp(join(tmpdir(), 'payment-events-'));
  let log = '';
  const server = new EmbeddedPostgres({
    port,
    password,
    databaseDir,
    persistent: false,
    autoRehydrateSymlinks: true, // needed on Linux, because its install script is not allowed to run
    createPostgresUser: process.getuid?.() === 0, // PostgreSQL refuses to run as root, as in a container
    onLog: (message) => (log += message),
  });
  try {
    await server.initialise();
    await server.start();
  } catch (cause) {
    await rm(databaseDir, { recursive: true, force: true });
    throw new Error(`PostgreSQL did not start.\n${log}`, { cause });
  }
  return {
    url: `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`,
    stop: () => server.stop(),
  };
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  await once(probe.close(), 'close');
  return port;
}
