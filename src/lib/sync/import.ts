import { prisma } from '../db';
import { MISSING_COST_WHERE } from '../cogs';
import { isBundleTitle } from '../title-match';
import { estimateFees, round2, toCents } from '../money';
import type { Marketplace } from '../enums';
import type {
  ImportResult,
  ImportSource,
  ImportWarning,
  ImportedLineItem,
  ImportedOrder,
} from './types';

/**
 * The shared import pipeline.
 *
 * Rules it holds to, in rough order of importance:
 *
 *  1. **Idempotent.** Every row is keyed on (marketplace, externalOrderId).
 *     Re-running a sync over an overlapping window updates rows instead of
 *     duplicating them — which matters because eBay finalizes fees days after
 *     the sale, so you *want* to re-sync.
 *  2. **Never invent a cost basis.** An imported sale for an item you never
 *     tracked has unknown COGS. It records zero and is flagged, rather than
 *     guessing a number that would quietly inflate your profit.
 *  3. **Never estimate over a real number.** If the source reports actual
 *     fees, those win. Estimates are only for sources that don't, and they're
 *     reported as warnings.
 *  4. **Derived state is recomputed, not incremented.** Units sold comes from
 *     summing the sales rows, so a re-import can't double-count.
 */

/** Multi-line orders: split order-level money across lines by value share. */
function allocate(total: number, lineValue: number, orderValue: number): number {
  if (orderValue <= 0) return 0;
  return round2((total * lineValue) / orderValue);
}

/**
 * Strings exports use to mean "no value".
 *
 * Depop writes the literal "N/A" in its SKU column on every row, and SKU is
 * the strongest matching signal there is — so taken at face value it matched
 * every garment in the file to the first one, collapsing 49 distinct items
 * into a single item with 49 units sold. Excel-armoured dashes (`="-"`) show
 * up in the same exports for the same reason.
 */
const BLANK_VALUES = new Set(['N/A', 'NA', 'N.A.', 'NONE', 'NULL', '-', '--', '="-"', '=""']);

function isBlankish(value: string): boolean {
  return BLANK_VALUES.has(value.toUpperCase());
}

function normalizeSku(sku: string | null | undefined): string | null {
  const s = sku?.trim();
  if (!s || isBlankish(s)) return null;
  return s.toUpperCase();
}

/**
 * Find the inventory item this line belongs to.
 *
 * SKU is the reliable signal — we push our own SKU to eBay, so anything
 * listed through this app comes back with it. Title matching is a fallback
 * for sales made before you started using the app, and is deliberately strict
 * (exact, case-insensitive) because a fuzzy match that attaches a sale to the
 * wrong item corrupts that item's profit history silently.
 */
async function matchItem(
  line: ImportedLineItem,
): Promise<{ itemId: string; matchedBy: 'sku' | 'title' } | null> {
  const sku = normalizeSku(line.sku);

  if (sku) {
    const bySku = await prisma.item.findFirst({
      where: { sku: { equals: sku } },
      select: { id: true },
    });
    if (bySku) return { itemId: bySku.id, matchedBy: 'sku' };
  }

  const title = line.title.trim();

  // Title matching is what collapses twenty sales of the same product onto one
  // item. A bundle title names the *buyer*, not the goods, so the same title
  // twice means two unrelated orders — merging them would put both sales under
  // one cost basis and quietly misprice both.
  if (title.length > 8 && !isBundleTitle(title)) {
    const byTitle = await prisma.item.findFirst({
      where: { title: { equals: title } },
      select: { id: true },
    });
    if (byTitle) return { itemId: byTitle.id, matchedBy: 'title' };
  }

  return null;
}

async function createPlaceholderItem(
  line: ImportedLineItem,
  marketplace: Marketplace,
  soldAt: Date,
): Promise<string> {
  const base = normalizeSku(line.sku) ?? `IMPORT-${marketplace.slice(0, 3)}`;
  let sku = base;

  // SKU is unique; an imported SKU may already belong to a different item.
  for (let n = 2; await prisma.item.findUnique({ where: { sku } }); n += 1) {
    sku = `${base}-${n}`;
    if (n > 200) {
      sku = `IMPORT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      break;
    }
  }

  const item = await prisma.item.create({
    data: {
      sku,
      title: line.title.slice(0, 200) || 'Imported sale',
      description: '',
      condition: 'USED_GOOD',
      // Deliberately zero: we do not know what this cost, and guessing would
      // corrupt every profit figure it touches.
      costBasis: 0,
      quantity: line.quantity,
      quantitySold: 0,
      status: 'SOLD',
      createdFromImport: true,
      purchaseDate: null,
      notes:
        `Created automatically from an imported ${marketplace} sale on ` +
        `${soldAt.toISOString().slice(0, 10)}. Set the cost basis to make ` +
        `profit reporting accurate for this item.`,
    },
  });

  return item.id;
}

/** Recompute from the sales rows so re-imports can't double-count. */
async function recomputeItemStock(itemId: string): Promise<void> {
  const [agg, item] = await Promise.all([
    prisma.sale.aggregate({ where: { itemId }, _sum: { quantity: true } }),
    prisma.item.findUnique({
      where: { id: itemId },
      select: { quantity: true, status: true },
    }),
  ]);
  if (!item) return;

  const sold = agg._sum.quantity ?? 0;
  // History is the truth: if more units sold than we thought we had, the
  // stock count was wrong, not the sales.
  const quantity = Math.max(item.quantity, sold);

  await prisma.item.update({
    where: { id: itemId },
    data: {
      quantitySold: sold,
      quantity,
      ...(sold >= quantity && sold > 0
        ? { status: 'SOLD' }
        : item.status === 'SOLD' && sold < quantity
          ? { status: 'ACTIVE' }
          : {}),
    },
  });
}

/** Rebuild the ledger entries for one sale. Called on insert and on update. */
async function writeLedger(
  saleId: string,
  itemId: string,
  marketplace: Marketplace,
  title: string,
  soldAt: Date,
  money: {
    salePrice: number;
    shippingCharged: number;
    fees: number;
    shippingCost: number;
    otherCosts: number;
  },
): Promise<void> {
  // Replace rather than append — a re-sync with corrected fees must not leave
  // the old numbers behind.
  await prisma.transaction.deleteMany({ where: { saleId, origin: 'AUTO' } });

  const entries: { type: string; amount: number; description: string; category: string }[] = [
    {
      type: 'SALE',
      amount: money.salePrice,
      description: `Sold ${title.slice(0, 60)}`,
      category: 'Revenue',
    },
  ];
  if (money.shippingCharged > 0) {
    entries.push({
      type: 'SHIPPING_INCOME',
      amount: money.shippingCharged,
      description: 'Shipping collected from buyer',
      category: 'Revenue',
    });
  }
  if (money.fees > 0) {
    entries.push({
      type: 'FEE',
      amount: -money.fees,
      description: `${marketplace} selling & processing fees`,
      category: 'Fees',
    });
  }
  if (money.shippingCost > 0) {
    entries.push({
      type: 'SHIPPING_COST',
      amount: -money.shippingCost,
      description: 'Postage & packaging',
      category: 'Shipping',
    });
  }
  if (money.otherCosts > 0) {
    entries.push({
      type: 'EXPENSE',
      amount: -money.otherCosts,
      description: 'Promotion & other selling costs',
      category: 'Fees',
    });
  }

  await prisma.transaction.createMany({
    data: entries.map((e) => ({
      date: soldAt,
      type: e.type,
      amount: e.amount,
      description: e.description,
      category: e.category,
      marketplace,
      itemId,
      saleId,
      origin: 'AUTO',
    })),
  });
}

export interface ImportOptions {
  marketplace: Marketplace;
  source: ImportSource;
  rangeStart?: Date | null;
  rangeEnd?: Date | null;
  filename?: string | null;
  /** Parse and match, but write nothing. Powers the CSV preview. */
  dryRun?: boolean;
  /**
   * Rows the caller already discarded before this pipeline saw them — CSV rows
   * with an unreadable date, say. Counted into the run record so the history
   * doesn't claim a 25-row file was fully imported when 5 rows never made it.
   */
  preSkipped?: number;
}

export async function importOrders(
  orders: ImportedOrder[],
  options: ImportOptions,
): Promise<ImportResult> {
  const warnings: ImportWarning[] = [];
  let imported = 0;
  let updated = 0;
  let failed = 0;
  const skipped = options.preSkipped ?? 0;
  let placeholdersCreated = 0;

  const syncRun = options.dryRun
    ? null
    : await prisma.syncRun.create({
        data: {
          marketplace: options.marketplace,
          source: options.source,
          status: 'RUNNING',
          rangeStart: options.rangeStart ?? null,
          rangeEnd: options.rangeEnd ?? null,
          filename: options.filename ?? null,
          ordersSeen: orders.length + skipped,
        },
      });

  const touchedItems = new Set<string>();
  // Counted rather than warned per-order: a 500-row import shouldn't emit 500
  // copies of the same sentence.
  let estimatedFeeCount = 0;
  let missingPostageCount = 0;

  for (const order of orders) {
    try {
      const orderValue = order.lineItems.reduce(
        (sum, l) => sum + toCents(l.price),
        0,
      );

      // Fees: real numbers win. Only estimate when the source didn't say.
      let orderFees = order.marketplaceFees;
      let orderPaymentFees = order.paymentFees;
      if (orderFees === null) {
        const gross = order.lineItems.reduce((s, l) => s + l.price, 0) + order.shippingCharged;
        const est = estimateFees(order.marketplace, gross);
        orderFees = est.marketplaceFees;
        if (orderPaymentFees === null) orderPaymentFees = est.paymentFees;
        estimatedFeeCount += 1;
      }
      orderPaymentFees ??= 0;

      // Postage is a real cost that most order feeds don't carry. Recording
      // zero is the only honest option, but profit is overstated until the
      // seller fills it in, so say so.
      if (order.shippingCost === null) missingPostageCount += 1;

      for (const [index, line] of order.lineItems.entries()) {
        // One Sale row per line item, so a two-item order maps to two items.
        const lineKey =
          order.lineItems.length === 1
            ? order.externalOrderId
            : `${order.externalOrderId}:${line.externalLineId ?? index}`;

        const lineValue = toCents(line.price);
        const share = (total: number) =>
          order.lineItems.length === 1
            ? round2(total)
            : allocate(total, lineValue, orderValue);

        let itemId: string;
        const match = await matchItem(line);

        if (match) {
          itemId = match.itemId;
          if (match.matchedBy === 'title') {
            warnings.push({
              order: order.orderNumber ?? order.externalOrderId,
              message: `Matched "${line.title.slice(0, 40)}" to inventory by title, not SKU. Check it's the right item.`,
            });
          }
        } else {
          if (options.dryRun) {
            placeholdersCreated += 1;
            warnings.push({
              order: order.orderNumber ?? order.externalOrderId,
              message: `No inventory match for "${line.title.slice(0, 40)}" — a placeholder item will be created with no cost basis.`,
            });
            imported += 1;
            continue;
          }
          itemId = await createPlaceholderItem(line, order.marketplace, order.soldAt);
          placeholdersCreated += 1;
          warnings.push({
            order: order.orderNumber ?? order.externalOrderId,
            message: `No inventory match for "${line.title.slice(0, 40)}" — created a placeholder item. Set its cost basis for accurate profit.`,
          });
        }

        if (options.dryRun) {
          imported += 1;
          continue;
        }

        const item = await prisma.item.findUnique({
          where: { id: itemId },
          select: { costBasis: true, title: true },
        });

        const costBasis = round2((item?.costBasis ?? 0) * line.quantity);
        const saleMoney = {
          salePrice: round2(line.price),
          shippingCharged: share(order.shippingCharged),
          taxCollected: share(order.taxCollected),
          marketplaceFees: share(orderFees),
          paymentFees: share(orderPaymentFees),
          shippingCost: share(order.shippingCost ?? 0),
          otherCosts: share(order.otherCosts ?? 0),
        };

        const existing = await prisma.sale.findUnique({
          where: {
            marketplace_externalOrderId: {
              marketplace: order.marketplace,
              externalOrderId: lineKey,
            },
          },
          select: { id: true },
        });

        const sale = await prisma.sale.upsert({
          where: {
            marketplace_externalOrderId: {
              marketplace: order.marketplace,
              externalOrderId: lineKey,
            },
          },
          create: {
            itemId,
            marketplace: order.marketplace,
            externalOrderId: lineKey,
            orderNumber: order.orderNumber ?? order.externalOrderId,
            quantity: line.quantity,
            ...saleMoney,
            costBasis,
            soldAt: order.soldAt,
            buyerName: order.buyerName ?? null,
            buyerLocation: order.buyerLocation ?? null,
            importedFrom: options.source,
            importedAt: new Date(),
            rawPayload: order.raw as never,
          },
          update: {
            // Money can be revised by the marketplace after the fact; the
            // item link and cost basis are ours and stay put.
            ...saleMoney,
            quantity: line.quantity,
            soldAt: order.soldAt,
            buyerName: order.buyerName ?? null,
            buyerLocation: order.buyerLocation ?? null,
            importedFrom: options.source,
            importedAt: new Date(),
            rawPayload: order.raw as never,
          },
        });

        await writeLedger(
          sale.id,
          itemId,
          order.marketplace,
          item?.title ?? line.title,
          order.soldAt,
          {
            salePrice: saleMoney.salePrice,
            shippingCharged: saleMoney.shippingCharged,
            fees: round2(saleMoney.marketplaceFees + saleMoney.paymentFees),
            shippingCost: saleMoney.shippingCost,
            otherCosts: saleMoney.otherCosts,
          },
        );

        touchedItems.add(itemId);
        if (existing) updated += 1;
        else imported += 1;
      }
    } catch (err) {
      failed += 1;
      warnings.push({
        order: order.orderNumber ?? order.externalOrderId,
        message: err instanceof Error ? err.message : 'Unknown error importing this order.',
      });
    }
  }

  if (!options.dryRun) {
    for (const itemId of touchedItems) {
      await recomputeItemStock(itemId);
    }
  }

  // Summary warnings last, so they read as conclusions rather than noise.
  if (estimatedFeeCount > 0) {
    warnings.push({
      order: `${estimatedFeeCount} ${estimatedFeeCount === 1 ? 'order' : 'orders'}`,
      message:
        'The source carried no fee data, so standard rate estimates were used. ' +
        'Replace them with your payout report figures for exact profit.',
    });
  }
  if (missingPostageCount > 0) {
    warnings.push({
      order: `${missingPostageCount} ${missingPostageCount === 1 ? 'order' : 'orders'}`,
      message:
        'No postage cost in the source, so it is recorded as $0 — profit on these ' +
        'is overstated by whatever you paid to ship. Add it on each sale, or import ' +
        'a shipping-label report.',
    });
  }
  if (placeholdersCreated > 0) {
    warnings.push({
      order: `${placeholdersCreated} ${placeholdersCreated === 1 ? 'item' : 'items'}`,
      message:
        'Created as placeholders with no cost basis, so their profit reads as pure ' +
        'revenue. Set a cost on each to make the numbers real.',
    });
  }

  const result: ImportResult = {
    ordersSeen: orders.length + skipped,
    imported,
    updated,
    skipped,
    failed,
    warnings,
    placeholdersCreated,
    syncRunId: syncRun?.id ?? 'dry-run',
  };

  if (syncRun) {
    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: failed > 0 && imported + updated === 0 ? 'FAILED' : 'COMPLETE',
        imported,
        updated,
        skipped,
        failed,
        // Cap the stored warnings — a 2,000-row CSV with a bad mapping would
        // otherwise write a megabyte of near-identical JSON.
        warnings: warnings.slice(0, 100) as never,
        finishedAt: new Date(),
      },
    });
  }

  return result;
}

/**
 * Imported sales still waiting on an answer about what the goods cost.
 *
 * Keyed on the item never having been costed rather than on `costBasis == 0`,
 * so an item confirmed as free drops out instead of being asked about forever.
 * See src/lib/cogs.ts.
 */
export async function countSalesMissingCost(): Promise<number> {
  return prisma.sale.count({ where: { item: MISSING_COST_WHERE } });
}
