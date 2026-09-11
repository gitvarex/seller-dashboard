import fs from 'node:fs';
import { parseCsv, mapCsvRows, mergeByOrderId } from '@/lib/sync/csv';
import { importOrders } from '@/lib/sync/import';
import { prisma } from '@/lib/db';
const S = '/tmp/claude-0/-home-user-seller-dashboard/e8a69674-89f2-52da-931c-6e4c221d64c3/scratchpad';

async function main() {
  for (const t of ['transaction','sale','comp','listing','photo','item','syncRun']) {
    await (prisma as never as Record<string,{deleteMany:()=>Promise<unknown>}>)[t].deleteMany();
  }
  const { rows } = parseCsv(fs.readFileSync(`${S}/mercari.csv`, 'utf8'));
  // The OLD mapping, bugs and all: buyer shipping as income, no bundle guard.
  const badMapping = {
    externalOrderId: 'Item Id', soldAt: 'Sold Date', title: 'Item Title',
    salePrice: 'Item Price', shippingCharged: 'Buyer Shipping Fee',
    marketplaceFees: 'Mercari Selling Fee', taxCollected: 'Sales Tax Charged to Buyer',
  } as const;
  const { orders } = mapCsvRows(rows, badMapping, 'MERCARI');
  await importOrders(mergeByOrderId(orders), { marketplace: 'MERCARI', source: 'CSV' });

  // Force the old bundle merge that the fix now prevents.
  const bundles = await prisma.item.findMany({ where: { title: { startsWith: 'Bundle for Ozymandias' } }, include: { sales: true } });
  if (bundles.length === 2) {
    const [keep, dupe] = bundles;
    await prisma.sale.updateMany({ where: { itemId: dupe.id }, data: { itemId: keep.id } });
    await prisma.transaction.updateMany({ where: { itemId: dupe.id }, data: { itemId: keep.id } });
    await prisma.item.delete({ where: { id: dupe.id } });
    await prisma.item.update({ where: { id: keep.id }, data: { quantity: 2, quantitySold: 2 } });
  }

  // Simulate 30 minutes of cost entry across every item.
  const items = await prisma.item.findMany({ select: { id: true } });
  let n = 0;
  for (const it of items) {
    const cost = 3 + (n++ % 7);
    await prisma.item.update({ where: { id: it.id }, data: { costBasis: cost, costConfirmedAt: new Date() } });
    const sales = await prisma.sale.findMany({ where: { itemId: it.id }, select: { id: true, quantity: true } });
    for (const s of sales) await prisma.sale.update({ where: { id: s.id }, data: { costBasis: cost * s.quantity } });
  }
  console.log('BROKEN STATE BUILT: items', await prisma.item.count(), '| sales', await prisma.sale.count(),
              '| costed', await prisma.item.count({ where: { costConfirmedAt: { not: null } } }));
}
main().finally(() => prisma.$disconnect());
