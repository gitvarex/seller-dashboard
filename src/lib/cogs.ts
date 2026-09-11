import { prisma } from './db';
import { computeSaleMoney, round2, sumMoney } from './money';
import type { Marketplace } from './enums';
export { isBundleTitle, costGroupKey } from './title-match';

/**
 * Cost-basis backfill.
 *
 * Importing history from eBay or Mercari gives you what each order *made*, and
 * nothing about what the goods *cost* — the marketplaces never knew. Every one
 * of those sales therefore lands with a zero cost basis, and until somebody
 * says otherwise its profit reads as pure revenue. This module is how that gap
 * gets closed.
 *
 * Two rules shape everything here:
 *
 *  1. **Zero is an answer, absence is not.** `costBasis == 0` cannot mean both
 *     "free" and "unanswered", so `costConfirmedAt` carries the answer and
 *     `costBasis` carries the number. Confirming a $0 cost retires the item
 *     from the queue for good.
 *  2. **Fill blanks, never rewrite history.** `Sale.costBasis` is snapshotted
 *     at sale time precisely so a later edit can't silently restate last
 *     quarter's profit. Backfill only touches snapshots that were never set
 *     (still zero on an item that was never costed), so an unanswered blank
 *     gets filled and a real recorded number is left alone.
 */

/** An item still owed an answer, with the sales that are waiting on it. */
export interface PendingCostItem {
  itemId: string;
  title: string;
  sku: string;
  photoUrl: string | null;
  /** Sales attached to this item, newest first. */
  sales: {
    id: string;
    marketplace: Marketplace;
    orderNumber: string | null;
    soldAt: Date;
    quantity: number;
    salePrice: number;
    /** Cash landed after fees and postage — the ceiling on any sensible cost. */
    netProceeds: number;
  }[];
  /** Units sold across those sales; the cost is per unit, so this scales it. */
  unitsSold: number;
  /** Combined net proceeds, i.e. today's overstated "profit" for this item. */
  netProceeds: number;
  soldAt: Date;
}

/**
 * The predicate for "nobody has said what this cost".
 *
 * Deliberately not "costBasis == 0": an item confirmed as free is settled, and
 * re-asking would mean the queue never empties.
 */
export const MISSING_COST_WHERE = {
  createdFromImport: true,
  costConfirmedAt: null,
} as const;

export interface MissingCostSummary {
  /** Items awaiting an answer. */
  items: number;
  /** Sales whose profit is overstated because of them. */
  sales: number;
  /** Profit currently booked on those sales, all of it unbacked by any cost. */
  overstatedProfit: number;
}

export async function getMissingCostSummary(): Promise<MissingCostSummary> {
  const sales = await prisma.sale.findMany({
    where: { item: MISSING_COST_WHERE },
    select: {
      itemId: true,
      salePrice: true,
      shippingCharged: true,
      marketplaceFees: true,
      paymentFees: true,
      shippingCost: true,
      otherCosts: true,
      costBasis: true,
    },
  });

  return {
    items: new Set(sales.map((s) => s.itemId)).size,
    sales: sales.length,
    overstatedProfit: sumMoney(sales.map((s) => computeSaleMoney(s).profit)),
  };
}

/**
 * The backfill queue, oldest sale first.
 *
 * Oldest first because the tail of an import is the part a seller remembers
 * least well; getting to it while the receipts are still open beats leaving it
 * for last.
 */
export async function listItemsMissingCost(limit = 500): Promise<PendingCostItem[]> {
  const items = await prisma.item.findMany({
    where: { ...MISSING_COST_WHERE, sales: { some: {} } },
    select: {
      id: true,
      title: true,
      sku: true,
      photos: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
      sales: {
        orderBy: { soldAt: 'desc' },
        select: {
          id: true,
          marketplace: true,
          orderNumber: true,
          soldAt: true,
          quantity: true,
          salePrice: true,
          shippingCharged: true,
          marketplaceFees: true,
          paymentFees: true,
          shippingCost: true,
          otherCosts: true,
          costBasis: true,
        },
      },
    },
    take: limit,
  });

  return items
    .map((item) => {
      const sales = item.sales.map((s) => ({
        id: s.id,
        marketplace: s.marketplace as Marketplace,
        orderNumber: s.orderNumber,
        soldAt: s.soldAt,
        quantity: s.quantity,
        salePrice: s.salePrice,
        netProceeds: computeSaleMoney(s).netProceeds,
      }));

      return {
        itemId: item.id,
        title: item.title,
        sku: item.sku,
        photoUrl: item.photos[0]?.url ?? null,
        sales,
        unitsSold: sales.reduce((n, s) => n + s.quantity, 0),
        netProceeds: sumMoney(sales.map((s) => s.netProceeds)),
        soldAt: sales.reduce<Date>(
          (oldest, s) => (s.soldAt < oldest ? s.soldAt : oldest),
          sales[0]?.soldAt ?? new Date(),
        ),
      };
    })
    .sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime());
}

export interface ApplyCostResult {
  /** Sale rows whose snapshot changed. */
  salesUpdated: number;
  /** Profit taken off the books by admitting the cost. Signed: a correction
   *  downwards returns profit. */
  profitCorrection: number;
}

/**
 * Record what one item cost, and push it through everything downstream.
 *
 * `unitCost` is per unit: a sale of three units books three times the cost.
 * Passing zero is how you say "this was free" — it confirms the item just the
 * same and stops the queue asking again.
 *
 * `overwrite` decides what happens to snapshots that already carry a number.
 * Left off (the default) it fills blanks only, so settled history is safe. The
 * backfill queue turns it on when correcting a figure it just wrote itself —
 * without that, fixing a typo would update the item and quietly leave the
 * wrong number on the sale.
 */
export async function confirmItemCost(
  itemId: string,
  unitCost: number,
  options: {
    purchaseDate?: Date | null;
    sourceName?: string | null;
    overwrite?: boolean;
  } = {},
): Promise<ApplyCostResult> {
  const cost = round2(Math.max(0, unitCost));

  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      title: true,
      quantity: true,
      costConfirmedAt: true,
      purchaseDate: true,
      sales: { select: { id: true, quantity: true, costBasis: true, soldAt: true } },
    },
  });
  if (!item) throw new Error('Item not found.');

  await prisma.item.update({
    where: { id: itemId },
    data: {
      costBasis: cost,
      costConfirmedAt: new Date(),
      ...(options.purchaseDate !== undefined ? { purchaseDate: options.purchaseDate } : {}),
      ...(options.sourceName !== undefined
        ? { sourceName: options.sourceName || null }
        : {}),
    },
  });

  // Blanks only unless correcting: a sale carrying a real snapshot is settled
  // history, and restating it is a decision the caller has to make explicitly.
  const candidates = options.overwrite
    ? item.sales
    : item.sales.filter((s) => s.costBasis === 0);

  let profitCorrection = 0;
  let salesUpdated = 0;

  for (const sale of candidates) {
    const saleCost = round2(cost * sale.quantity);
    if (saleCost === sale.costBasis) continue;
    await prisma.sale.update({
      where: { id: sale.id },
      data: { costBasis: saleCost },
    });
    profitCorrection = round2(profitCorrection + saleCost - sale.costBasis);
    salesUpdated += 1;
  }

  await writePurchaseEntry(itemId, item.title, cost, item.quantity, {
    purchaseDate:
      options.purchaseDate ??
      item.purchaseDate ??
      // No purchase date on record: date the outlay to the earliest sale, so
      // it lands in a period the seller recognises rather than today.
      item.sales.reduce<Date | null>(
        (oldest, s) => (!oldest || s.soldAt < oldest ? s.soldAt : oldest),
        null,
      ),
  });

  return { salesUpdated, profitCorrection };
}

/**
 * Post (or repost) the cash-out entry for buying this item.
 *
 * Replaces rather than appends: correcting a cost you already entered must not
 * leave the old outlay sitting in the ledger.
 */
async function writePurchaseEntry(
  itemId: string,
  title: string,
  unitCost: number,
  quantity: number,
  options: { purchaseDate: Date | null },
): Promise<void> {
  await prisma.transaction.deleteMany({
    where: { itemId, type: 'PURCHASE', origin: 'AUTO' },
  });

  const total = round2(unitCost * Math.max(1, quantity));
  if (total <= 0) return;

  await prisma.transaction.create({
    data: {
      date: options.purchaseDate ?? new Date(),
      type: 'PURCHASE',
      amount: -total,
      description: `Bought ${title.slice(0, 60)}`,
      category: 'Inventory',
      itemId,
      origin: 'AUTO',
    },
  });
}

/**
 * Apply one cost across several items — the grouped path.
 *
 * Sequential rather than concurrent: these are small writes against a local
 * SQLite file, where parallel transactions buy nothing and contend for the
 * same write lock.
 */
export async function confirmItemCosts(
  itemIds: string[],
  unitCost: number,
  options: { purchaseDate?: Date | null; sourceName?: string | null; overwrite?: boolean } = {},
): Promise<ApplyCostResult> {
  let salesUpdated = 0;
  let profitCorrection = 0;

  for (const id of itemIds) {
    const r = await confirmItemCost(id, unitCost, options);
    salesUpdated += r.salesUpdated;
    profitCorrection = round2(profitCorrection + r.profitCorrection);
  }

  return { salesUpdated, profitCorrection };
}

/** Park several items at once. */
export async function skipItemCosts(itemIds: string[], note?: string): Promise<void> {
  for (const id of itemIds) await skipItemCost(id, note);
}

/**
 * Retire an item from the queue without naming a figure.
 *
 * For stock whose cost is genuinely unknowable — a bulk lot bought years ago,
 * inherited inventory. The cost stays zero and the profit stays overstated,
 * but that is now a recorded decision rather than an open question, and the
 * item stops interrupting the ones that can still be answered.
 */
export async function skipItemCost(itemId: string, note?: string): Promise<void> {
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: { notes: true },
  });

  const stamp = `Cost basis marked unknown on ${new Date().toISOString().slice(0, 10)}${
    note ? ` — ${note}` : ''
  }. Profit on this item is overstated by whatever it cost.`;

  await prisma.item.update({
    where: { id: itemId },
    data: {
      costConfirmedAt: new Date(),
      notes: item?.notes ? `${item.notes}\n\n${stamp}` : stamp,
    },
  });
}
