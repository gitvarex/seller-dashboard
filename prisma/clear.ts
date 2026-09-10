import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * Wipe every item, sale, listing and ledger entry, plus the uploaded photos.
 *
 * The intended use is once: clearing the demo data out before the first real
 * item goes in. It is deliberately awkward to run by accident, because after
 * that first real item the same command destroys the business's records.
 *
 * Settings and marketplace connections are left alone — those are
 * configuration, not data, and re-doing the eBay OAuth dance for no reason is
 * a bad surprise. `--all` includes them.
 */

const raw = process.env.DATABASE_URL ?? 'file:./prisma/dev.db';
const url =
  raw.startsWith('file:') && !path.isAbsolute(raw.slice(5))
    ? `file:${path.join(process.cwd(), raw.slice(5))}`
    : raw;

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');

async function main() {
  const args = process.argv.slice(2);
  const includeConfig = args.includes('--all');
  const assumeYes = args.includes('--yes') || args.includes('-y');

  const [items, sales, listings, transactions, photos, connections] = await Promise.all([
    prisma.item.count(),
    prisma.sale.count(),
    prisma.listing.count(),
    prisma.transaction.count(),
    prisma.photo.count(),
    prisma.marketplaceConnection.count(),
  ]);

  if (items + sales + listings + transactions === 0) {
    console.log('Nothing to clear — the database is already empty.');
    return;
  }

  console.log('This will permanently delete:\n');
  console.log(`  ${items} items`);
  console.log(`  ${sales} sales`);
  console.log(`  ${listings} listings`);
  console.log(`  ${transactions} ledger entries`);
  console.log(`  ${photos} photos (files removed from public/uploads too)`);
  if (includeConfig) {
    console.log(`  ${connections} marketplace connections (you'll reconnect eBay)`);
    console.log('  all app settings');
  } else {
    console.log('\nKeeping: app settings and marketplace connections (--all removes those too).');
  }

  // The count is the safety rail: a demo database has 12 items, so anything
  // much larger is probably real work that someone is about to lose.
  if (!assumeYes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('\nType DELETE to confirm: ');
    rl.close();
    if (answer.trim() !== 'DELETE') {
      console.log('Cancelled. Nothing was deleted.');
      process.exitCode = 1;
      return;
    }
  }

  // Order matters: children before parents, so nothing is orphaned if this
  // stops halfway.
  await prisma.transaction.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.comp.deleteMany();
  await prisma.listing.deleteMany();
  await prisma.photo.deleteMany();
  await prisma.item.deleteMany();
  await prisma.syncRun.deleteMany();

  if (includeConfig) {
    await prisma.marketplaceConnection.deleteMany();
    await prisma.appSetting.deleteMany();
  }

  // Photo rows are gone; the files they pointed at would otherwise linger.
  let filesRemoved = 0;
  try {
    for (const name of await fs.readdir(UPLOAD_DIR)) {
      if (name.startsWith('.')) continue;
      await fs.unlink(path.join(UPLOAD_DIR, name));
      filesRemoved += 1;
    }
  } catch (err) {
    // No uploads directory yet is the normal case on a fresh install.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  console.log(`\nCleared. ${filesRemoved} photo ${filesRemoved === 1 ? 'file' : 'files'} removed.`);
  console.log('The app is now empty and ready for your own inventory.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
