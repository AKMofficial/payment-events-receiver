// `pnpm dev`: the built service with a throwaway PostgreSQL, for a laptop without Docker.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { startPostgres } from '../test/postgres.ts';

const { url, stop } = await startPostgres();
const env = {
  PORT: '8080',
  WEBHOOK_SECRET: 'whsec_test',
  ...process.env,
  DATABASE_URL: url,
};
try {
  execFileSync(process.execPath, ['dist/migrate.js'], { stdio: 'inherit', env });
  console.log(`Starting on http://localhost:${env.PORT}, stop with Ctrl+C`);
  // Its own process: the service exits on a signal before PostgreSQL could clean up after itself.
  const service = spawn(process.execPath, ['dist/main.js'], { stdio: 'inherit', env });
  process.on('exit', () => service.kill());
  // A closed terminal. Without this, PostgreSQL and its files stay behind.
  process.on('SIGHUP', () => service.kill());
  const [code] = await once(service, 'exit');
  process.exitCode = code ?? 1;
} finally {
  await stop();
}
