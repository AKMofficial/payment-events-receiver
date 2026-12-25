import { maxHeaderSize } from 'node:http';
import { ConsoleLogger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { CONFIG, type Config } from './config.js';
import { Database } from './database.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({ controllers: [PaymentsController], providers: [Database, PaymentsService] })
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

type Reply = { code(status: number): { send(): unknown } };

/** Nest's `rawBody` option parses first: broken JSON would get 400 before the signature check. */
function rawBodyAdapter(): FastifyAdapter {
  const adapter = new FastifyAdapter({
    // An event has a few hundred bytes, and every byte is hashed before we know who sent it.
    bodyLimit: 100 * 1024,
    // The default refuses ids over 100 characters. No URL is longer than this.
    routerOptions: { maxParamLength: maxHeaderSize },
    // The router's own refusals, such as a broken URL, name Fastify.
    frameworkErrors: (_error: unknown, _request: unknown, reply: Reply) => {
      reply.code(404).send();
    },
  });
  const server = adapter.getInstance();
  server.removeAllContentTypeParsers();
  server.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );
  return adapter;
}

export async function createApp(config: Config): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    { module: AppModule, providers: [{ provide: CONFIG, useValue: config }] },
    rawBodyAdapter(),
    { bodyParser: false, logger: new JsonLogger({ json: true, flattenParams: true }) },
  );
  // Nest ends by raising the signal again, and Linux ignores that for a container's first process.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'], { useProcessExit: true });
  return app;
}
