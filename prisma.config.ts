import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI config. The runtime connection lives in src/lib/db.ts via the
 * driver adapter; this is only for migrations and Studio.
 */

const databaseUrl = process.env.DATABASE_URL;

/**
 * `prisma generate` only reads the schema — it never opens a connection.
 *
 * It also runs as this package's postinstall hook, so demanding a URL here
 * meant `npm install` failed on every fresh clone: you cannot create `.env`
 * from a checkout you have not finished installing. Generate is therefore
 * allowed through without one.
 */
const needsDatabase = !process.argv.includes('generate');

// For the commands that genuinely connect, name the actual problem. Prisma's
// own message ("The datasource.url property is required in your Prisma config
// file") sends people editing this file instead of creating their .env.
if (!databaseUrl && needsDatabase) {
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
    // Only reached with a real value by the commands that connect; the
    // fallback exists so `generate` has something syntactically valid.
    url: databaseUrl ?? 'file:./prisma/dev.db',
  },
});
