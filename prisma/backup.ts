import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * Snapshot the database to `backups/`.
 *
 * Uses SQLite's `VACUUM INTO` rather than copying the file. A plain copy of a
 * live SQLite database can catch it mid-write, or miss a write-ahead log that
 * hasn't been folded in yet, and produce a backup that only fails when you
 * need it. `VACUUM INTO` writes a consistent, already-compacted snapshot even
 * while the app is running.
 *
 * Photos are not copied: they are immutable files that would be duplicated on
 * every run. Include `public/uploads` in whatever offsite backup you use.
 */

const raw = process.env.DATABASE_URL ?? 'file:./prisma/dev.db';
const url =
  raw.startsWith('file:') && !path.isAbsolute(raw.slice(5))
    ? `file:${path.join(process.cwd(), raw.slice(5))}`
    : raw;

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

const BACKUP_DIR = path.join(process.cwd(), 'backups');
/** Keep a month of daily snapshots; older ones are pruned. */
const KEEP = Number(process.env.BACKUP_KEEP) || 30;

async function main() {
  await fs.mkdir(BACKUP_DIR, { recursive: true });

  // Colons are legal on macOS and Linux but confuse enough tooling to avoid.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const target = path.join(BACKUP_DIR, `seller-${stamp}.db`);

  // VACUUM INTO refuses to overwrite, which is the behaviour we want.
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);

  const [{ size }, items, sales] = await Promise.all([
    fs.stat(target),
    prisma.item.count(),
    prisma.sale.count(),
  ]);

  console.log(
    `Backed up ${items} items and ${sales} sales ` +
      `(${(size / 1024 / 1024).toFixed(1)} MB) to backups/${path.basename(target)}`,
  );

  const snapshots = (await fs.readdir(BACKUP_DIR))
    .filter((f) => f.startsWith('seller-') && f.endsWith('.db'))
    .sort();

  const stale = snapshots.slice(0, Math.max(0, snapshots.length - KEEP));
  for (const f of stale) await fs.unlink(path.join(BACKUP_DIR, f));
  if (stale.length > 0) {
    console.log(`Pruned ${stale.length} old ${stale.length === 1 ? 'snapshot' : 'snapshots'}.`);
  }

  const photos = await prisma.photo.count();
  if (photos > 0) {
    console.log(
      `\nNote: ${photos} photos live in public/uploads and are not in this file. ` +
        'Make sure that directory is in your offsite backup too.',
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
