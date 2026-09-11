import 'dotenv/config';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * Inspect imported sales for the mistakes older versions of the importer made,
 * and say which — if any — affect this database.
 *
 * Read-only. It changes nothing, because the alternative on offer was "clear
 * everything and import again", which throws away every cost already entered
 * by hand. Most of these problems turn out to be absent, and the ones that are
 * present are usually a handful of rows worth repairing in place.
 *
 * Run with `npm run db:doctor`.
 */

const raw = process.env.DATABASE_URL ?? 'file:./prisma/dev.db';
const url =
  raw.startsWith('file:') && !path.isAbsolute(raw.slice(5))
    ? `file:${path.join(process.cwd(), raw.slice(5))}`
    : raw;

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

/**
 * Marketplaces where the buyer pays the platform for postage and the platform
 * supplies the label. That money never reaches the seller, so recording it as
 * income overstates revenue by the whole shipping bill.
 */
const BUYER_PAYS_PLATFORM = ['MERCARI', 'DEPOP'] as const;

const BLANKISH = new Set(['N/A', 'NA', 'NONE', 'NULL', '-', '--', '="-"']);

interface Finding {
  ok: boolean;
  title: string;
  detail: string;
  fix?: string;
}

const findings: Finding[] = [];

function report(f: Finding) {
  findings.push(f);
}

/** Bundles merged with each other, from before title matching skipped them. */
async function checkBundleMerges() {
  const items = await prisma.item.findMany({
    where: { createdFromImport: true },
    select: { id: true, title: true, _count: { select: { sales: true } } },
  });
  const merged = items.filter(
    (i) => /^\s*bundle\b/i.test(i.title) && i._count.sales > 1,
  );

  report({
    ok: merged.length === 0,
    title: 'Bundles kept separate',
    detail:
      merged.length === 0
        ? 'No bundle is holding more than one order.'
        : `${merged.length} bundle ${merged.length === 1 ? 'item is' : 'items are'} holding ` +
          `more than one order: ${merged.map((m) => `"${m.title}"`).join(', ')}. ` +
          'A bundle title names the buyer, not the goods, so these are unrelated ' +
          'orders sharing one cost basis.',
    fix: 'npm run db:repair -- --bundles   (splits them, keeps everything else)',
  });
}

/**
 * Mercari sales that recorded buyer shipping as income.
 *
 * On Mercari the buyer pays Mercari for the label; it never reaches the
 * seller. The old mapping counted it as revenue.
 */
async function checkMercariShipping() {
  const bad = await prisma.sale.findMany({
    where: { marketplace: { in: [...BUYER_PAYS_PLATFORM] }, shippingCharged: { gt: 0 } },
    select: { shippingCharged: true },
  });
  const total = bad.reduce((n, s) => n + s.shippingCharged, 0);

  report({
    ok: bad.length === 0,
    title: 'Buyer shipping excluded from revenue',
    detail:
      bad.length === 0
        ? 'No Mercari or Depop sale counts buyer shipping as income, which is correct.'
        : `${bad.length} Mercari/Depop sales count buyer shipping as revenue, overstating ` +
          `takings by $${total.toFixed(2)}. Those platforms keep that money and supply the label.`,
    fix: 'npm run db:repair -- --buyer-shipping   (zeroes it, keeps your costs)',
  });
}

/** Footer lines ("Totals:", "Report generated on:") imported as sales. */
async function checkFooterRows() {
  const junk = await prisma.item.findMany({
    where: {
      createdFromImport: true,
      OR: [{ title: { startsWith: 'Totals' } }, { title: { startsWith: 'Report generated' } }],
    },
    select: { id: true, title: true },
  });

  report({
    ok: junk.length === 0,
    title: 'No export footers imported as sales',
    detail:
      junk.length === 0
        ? 'No summary line was mistaken for an item.'
        : `${junk.length} export footer ${junk.length === 1 ? 'line is' : 'lines are'} in ` +
          `inventory: ${junk.map((j) => `"${j.title}"`).join(', ')}.`,
    fix: 'npm run db:repair -- --footers   (deletes those items and their sales)',
  });
}

/**
 * Distinct products collapsed onto one item by a placeholder SKU.
 *
 * Depop writes "N/A" in its SKU column on every row; taken literally it
 * matched every garment to the first one.
 */
async function checkSkuCollapse() {
  const suspects = await prisma.item.findMany({
    where: { createdFromImport: true },
    select: {
      id: true,
      sku: true,
      title: true,
      sales: { select: { rawPayload: true }, take: 200 },
    },
  });

  const collapsed = suspects.filter((item) => {
    if (!BLANKISH.has(item.sku.toUpperCase().split('-')[0])) return false;
    // Genuinely repeated product vs. many different ones stacked together:
    // compare the titles the rows themselves carried.
    const titles = new Set(
      item.sales
        .map((s) => {
          const row = s.rawPayload as Record<string, unknown> | null;
          if (!row) return null;
          for (const [k, v] of Object.entries(row)) {
            if (/title|description|item name/i.test(k) && typeof v === 'string') {
              return v.split(/\r?\n/)[0].trim().slice(0, 60);
            }
          }
          return null;
        })
        .filter(Boolean) as string[],
    );
    return titles.size > 1;
  });

  report({
    ok: collapsed.length === 0,
    title: 'No products merged by a placeholder SKU',
    detail:
      collapsed.length === 0
        ? 'No item is holding sales of visibly different products.'
        : `${collapsed.length} ${collapsed.length === 1 ? 'item holds' : 'items hold'} sales ` +
          'of visibly different products, merged because the export wrote "N/A" in ' +
          'its SKU column.',
    fix: 'Clear and re-import that marketplace; the rows cannot be split reliably.',
  });
}

/**
 * Postage the seller paid that never made it in.
 *
 * The original CSV row is kept on each sale, so a column an older mapping
 * missed can still be recovered without re-importing anything.
 */
async function checkMissingPostage() {
  const sales = await prisma.sale.findMany({
    where: { importedFrom: 'CSV', shippingCost: 0 },
    select: { id: true, rawPayload: true },
  });

  let total = 0;
  let count = 0;
  for (const sale of sales) {
    const row = sale.rawPayload as Record<string, unknown> | null;
    if (!row) continue;
    for (const [key, value] of Object.entries(row)) {
      if (!/seller shipping|usps cost|label cost|postage/i.test(key)) continue;
      const n = Number(String(value).replace(/[^0-9.]/g, ''));
      if (Number.isFinite(n) && n > 0) {
        total += n;
        count += 1;
      }
      break;
    }
  }

  report({
    ok: count === 0,
    title: 'Postage you paid is recorded',
    detail:
      count === 0
        ? 'No sale is missing a postage cost its export actually carried.'
        : `${count} sales have $${total.toFixed(2)} of postage in the original export ` +
          'that was never imported, so profit on them reads high by that much.',
    fix: 'npm run db:repair -- --postage   (reads it back off the stored rows)',
  });
}

/** How much of the books is still unbacked by a cost. */
async function summarise() {
  const [items, sales, pending] = await Promise.all([
    prisma.item.count(),
    prisma.sale.count(),
    prisma.item.count({ where: { createdFromImport: true, costConfirmedAt: null } }),
  ]);
  const byMarket = await prisma.sale.groupBy({
    by: ['marketplace'],
    _count: true,
    _sum: { salePrice: true },
  });

  console.log(`\n${items} items · ${sales} sales`);
  for (const m of byMarket) {
    console.log(
      `   ${m.marketplace.padEnd(10)} ${String(m._count).padStart(4)} sales   ` +
        `$${(m._sum.salePrice ?? 0).toFixed(2)}`,
    );
  }
  const costed = await prisma.item.count({
    where: { createdFromImport: true, costConfirmedAt: { not: null } },
  });
  console.log(`\n   ${costed} imported items costed, ${pending} still to do`);
}

async function main() {
  console.log('Checking imported sales…');

  await checkBundleMerges();
  await checkMercariShipping();
  await checkFooterRows();
  await checkSkuCollapse();
  await checkMissingPostage();

  const problems = findings.filter((f) => !f.ok);

  console.log('');
  for (const f of findings) {
    console.log(`${f.ok ? '  ok  ' : ' FIX  '} ${f.title}`);
    console.log(`       ${f.detail}`);
    if (!f.ok && f.fix) console.log(`       → ${f.fix}`);
  }

  await summarise();

  console.log('');
  if (problems.length === 0) {
    console.log('Nothing to fix. Your imported data is sound — no need to re-import.');
  } else {
    console.log(
      `${problems.length} thing${problems.length === 1 ? '' : 's'} to fix. ` +
        'Each repair above is targeted; none of them touch the costs you have entered.',
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
