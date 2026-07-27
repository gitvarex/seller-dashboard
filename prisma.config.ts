import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI config. The runtime connection lives in src/lib/db.ts via the
 * driver adapter; this is only for migrations and Studio.
 */

const databaseUrl = process.env.DATABASE_URL;

// Without this, forgetting `cp .env.example .env` produces "The datasource.url
// property is required in your Prisma config file", which sends people editing
// this file instead of creating their .env.
if (!databaseUrl) {
  throw new Error(
    'DATABASE_URL is not set.\n\n' +
      'If this is a fresh clone, create your env file first:\n' +
      '  cp .env.example .env\n\n' +
      'Then re-run this command.',
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
});
