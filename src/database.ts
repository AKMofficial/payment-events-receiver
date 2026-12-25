import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Pool, types } from 'pg';
import { CONFIG, type Config } from './config.js';

// The driver returns bigint as text. Every amount we accept fits in a number.
types.setTypeParser(types.builtins.INT8, Number);

@Injectable()
export class Database extends Pool implements OnApplicationShutdown {
  constructor(@Inject(CONFIG) config: Config) {
    super({
      connectionString: config.DATABASE_URL,
      // Per instance: deploy/deploy.sh has the sum that must stay under the server's limit.
      max: 5,
      // All off by default, and then a database that stops answering hangs the request for ever.
      connectionTimeoutMillis: 5_000,
      query_timeout: 3_000,
      // Shorter, so that the server drops the query too and frees its connection.
      statement_timeout: 2_500,
    });
    // Without a listener, losing an idle connection ends the process.
    this.on('error', (error) =>
      new Logger(Database.name).warn(`connection lost: ${error.message}`),
    );
  }

  // The last shutdown hook: requests that are still running need the pool until they are answered.
  async onApplicationShutdown(): Promise<void> {
    await this.end();
  }
}
