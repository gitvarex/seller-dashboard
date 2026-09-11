import 'dotenv/config';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * Targeted repairs for what `npm run db:doctor` finds.
 *
 * Every one of these preserves the costs already entered by hand. That is the
 * whole point: the alternative is clearing and re-importing, which is cheap
 * for the machine and expensive for the person who spent an evening costing
 * two hundred sales.
 *
 *   npm run db:repair -- --bundles            split merged bundle orders
 *   npm run db:repair -- --buyer-shipping      drop buyer shipping from revenue
 *   npm run db:repair -- --footers            delete imported export footers
 *   npm run db:repair -- --postage            recover postage from stored rows
 *   npm run db:repair -- --all                all of the above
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

/**
 * Give each order in a merged bundle its own item.
 *
 * The oldest sale keeps the existing item, cost and all. Every other sale gets
 * a fresh item carrying the same title but no cost, because a cost entered for
 * one buyer's bundle says nothing about another's. Those land back in the
 * cost queue as the only new questions.
 */
async function repairBundles(): Promise<number> {
  const items = await prisma.item.findMany({
    where: { createdFromImport: true },
    select: {
      id: true,
      title: true,
      sku: true,
      sales: { select: { id: true, soldAt: true, quantity: true }, orderBy: { soldAt: 'asc' } },
    },
  });

  const merged = items.filter((i) => /^\s*bundle\b/i.test(i.title) && i.sales.length > 1);
  let split = 0;

  for (const item of merged) {
    // Keep the first sale where it is; move the rest out.
    for (const sale of item.sales.slice(1)) {
      let sku = `${item.sku}-SPLIT-${split + 1}`;
      for (let n = 2; await prisma.item.findUnique({ where: { sku } }); n += 1) {
        sku = `${item.sku}-SPLIT-${split + 1}-${n}`;
      }

      const fresh = await prisma.item.create({
        data: {
          sku,
          title: item.title,
          description: '',
          condition: 'USED_GOOD',
          costBasis: 0,
          // Deliberately unanswered: this is a different buyer's bundle, so
          // the cost recorded for the other one does not apply.
          costConfirmedAt: null,
          quantity: sale.quantity,
          quantitySold: sale.quantity,
          status: 'SOLD',
          createdFromImport: true,
          notes:
            'Split out of a bundle that had been merged with another order of ' +
            'the same name. Its cost is unknown and it is back in the cost queue.',
        },
      });

      await prisma.sale.update({
        where: { id: sale.id },
        data: { itemId: fresh.id, costBasis: 0 },
      });
      await prisma.transaction.updateMany({
        where: { saleId: sale.id },
        data: { itemId: fresh.id },
      });
      split += 1;
    }

    // The original item now covers only its remaining sales.
    const remaining = await prisma.sale.aggregate({
      where: { itemId: item.id },
      _sum: { quantity: true },
    });
    const sold = remaining._sum.quantity ?? 0;
    await prisma.item.update({
      where: { id: item.id },
      data: { quantity: Math.max(1, sold), quantitySold: sold },
    });
  }

  console.log(
    merged.length === 0
      ? 'Bundles: nothing to split.'
      : `Bundles: split ${split} order${split === 1 ? '' : 's'} out of ${merged.length} ` +
        `merged item${merged.length === 1 ? '' : 's'}. They are back in the cost queue.`,
  );
  return split;
}

/**
 * Remove Mercari buyer shipping from revenue.
 *
 * The buyer pays Mercari for the label and the seller never sees it, so it was
 * never income. The sale, its fees and its cost basis are untouched; only the
 * shipping line and the ledger entry it produced go.
 */
async function repairMercariShipping(): Promise<number> {
  const sales = await prisma.sale.findMany({
    where: { marketplace: { in: [...BUYER_PAYS_PLATFORM] }, shippingCharged: { gt: 0 } },
    select: { id: true, shippingCharged: true },
  });

  for (const sale of sales) {
    await prisma.sale.update({ where: { id: sale.id }, data: { shippingCharged: 0 } });
    await prisma.transaction.deleteMany({
      where: { saleId: sale.id, type: 'SHIPPING_INCOME', origin: 'AUTO' },
    });
  }

  const total = sales.reduce((n, s) => n + s.shippingCharged, 0);
  console.log(
    sales.length === 0
      ? 'Buyer shipping: nothing to correct.'
      : `Buyer shipping: removed $${total.toFixed(2)} of phantom revenue from ` +
        `${sales.length} sales.`,
  );
  return sales.length;
}

/**
 * Recover postage from the stored CSV row.
 *
 * Each imported sale keeps the row it came from, so a column an older mapping
 * missed is still there to read — no re-import, no re-costing. The ledger
 * entry is written to match.
 */
async function repairPostage(): Promise<number> {
  const sales = await prisma.sale.findMany({
    where: { importedFrom: 'CSV', shippingCost: 0 },
    select: { id: true, itemId: true, marketplace: true, soldAt: true, rawPayload: true },
  });

  let fixed = 0;
  let total = 0;

  for (const sale of sales) {
    const row = sale.rawPayload as Record<string, unknown> | null;
    if (!row) continue;

    for (const [key, value] of Object.entries(row)) {
      if (!/seller shipping|usps cost|label cost|postage/i.test(key)) continue;
      const amount = Number(String(value).replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(amount) || amount <= 0) break;

      await prisma.sale.update({
        where: { id: sale.id },
        data: { shippingCost: Math.round(amount * 100) / 100 },
      });
      await prisma.transaction.deleteMany({
        where: { saleId: sale.id, type: 'SHIPPING_COST', origin: 'AUTO' },
      });
      await prisma.transaction.create({
        data: {
          date: sale.soldAt,
          type: 'SHIPPING_COST',
          amount: -Math.round(amount * 100) / 100,
          description: 'Postage & packaging',
          category: 'Shipping',
          marketplace: sale.marketplace,
          itemId: sale.itemId,
          saleId: sale.id,
          origin: 'AUTO',
        },
      });
      fixed += 1;
      total += amount;
      break;
    }
  }

  console.log(
    fixed === 0
      ? 'Postage: nothing to recover.'
      : `Postage: recovered $${total.toFixed(2)} across ${fixed} sales from the stored rows.`,
  );
  return fixed;
}

/** Delete items created from an export's own footer lines. */
async function repairFooters(): Promise<number> {
  const junk = await prisma.item.findMany({
    where: {
      createdFromImport: true,
      OR: [{ title: { startsWith: 'Totals' } }, { title: { startsWith: 'Report generated' } }],
    },
    select: { id: true, title: true },
  });

  for (const item of junk) {
    // Sales and their ledger entries cascade from the item.
    await prisma.item.delete({ where: { id: item.id } });
  }

  console.log(
    junk.length === 0
      ? 'Footers: nothing to delete.'
      : `Footers: deleted ${junk.length} non-item${junk.length === 1 ? '' : 's'}.`,
  );
  return junk.length;
}

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const wanted = {
    bundles: all || args.includes('--bundles'),
    mercariShipping: all || args.includes('--buyer-shipping') || args.includes('--mercari-shipping'),
    footers: all || args.includes('--footers'),
    postage: all || args.includes('--postage'),
  };

  if (!Object.values(wanted).some(Boolean)) {
    console.log('Nothing selected. Run `npm run db:doctor` first, then one of:\n');
    console.log('  npm run db:repair -- --bundles');
    console.log('  npm run db:repair -- --buyer-shipping');
    console.log('  npm run db:repair -- --footers');
    console.log('  npm run db:repair -- --postage');
    console.log('  npm run db:repair -- --all');
    return;
  }

  console.log('Repairing. Costs you have entered are not touched.\n');
  if (wanted.bundles) await repairBundles();
  if (wanted.mercariShipping) await repairMercariShipping();
  if (wanted.footers) await repairFooters();
  if (wanted.postage) await repairPostage();
  console.log('\nDone. Run `npm run db:doctor` again to confirm.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
