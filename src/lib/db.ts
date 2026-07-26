import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '@/generated/prisma/client';

/**
 * Prisma 7 gets its connection from a driver adapter rather than the schema.
 *
 * The URL in DATABASE_URL is relative to the project root, but Next.js route
 * handlers don't always run with the project root as cwd, so resolve it to an
 * absolute path once here.
 */
function resolveDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL ?? 'file:./prisma/dev.db';
  if (!raw.startsWith('file:')) return raw;

  const filePath = raw.slice('file:'.length);
  if (path.isAbsolute(filePath)) return raw;

  return `file:${path.join(process.cwd(), filePath)}`;
}

function createClient() {
  const adapter = new PrismaBetterSqlite3({ url: resolveDatabaseUrl() });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

// Next.js dev mode re-evaluates modules on every hot reload; without a global
// cache each reload would open another SQLite connection.
const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createClient>;
};

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
