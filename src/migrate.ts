import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

const { DATABASE_URL } = process.env;
// Without an address the driver would quietly use whatever PostgreSQL runs on this machine.
if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = new Client(DATABASE_URL);
await client.connect();
// PostgreSQL runs the whole file as one transaction, so an error leaves nothing half done.
await client.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
await client.end();
