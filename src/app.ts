import { ConsoleLogger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { CONFIG, type Config } from './config.js';

@Module({})
class AppModule {}

const SEVERITY = {
  verbose: 'DEBUG',
  debug: 'DEBUG',
  log: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

/** Cloud Logging reads the level from `severity`, and Nest writes only `level`. */
class JsonLogger extends ConsoleLogger {
  protected override getJsonLogObject(...args: Parameters<ConsoleLogger['getJsonLogObject']>) {
    const entry = super.getJsonLogObject(...args);
    return { severity: SEVERITY[entry.level], ...entry };
  }
}

export async function createApp(config: Config): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    { module: AppModule, providers: [{ provide: CONFIG, useValue: config }] },
    new FastifyAdapter(),
    { logger: new JsonLogger({ json: true, flattenParams: true }) },
  );
  // Nest ends by raising the signal again, and Linux ignores that for a container's first process.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'], { useProcessExit: true });
  return app;
}
