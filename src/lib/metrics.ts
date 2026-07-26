import { prisma } from './db';
import { computeSaleMoney, fromCents, round2, sumMoney, toCents } from './money';
import type { Marketplace } from './enums';

/**
 * Dashboard aggregations.
 *
 * Everything here reads from `Sale` rather than the transaction ledger, so a
 * hand-entered expense never inflates "revenue". The ledger is the cash view;
 * these are the business view. They answer different questions on purpose.
 */

const DAY = 24 * 60 * 60 * 1000;

export interface Kpis {
  revenue: number;
  profit: number;
  margin: number | null;
  unitsSold: number;
  avgSalePrice: number | null;
  avgDaysToSell: number | null;
  /** Change vs the immediately preceding window of the same length. */
  revenueDelta: number | null;
  profitDelta: number | null;
}

export interface InventorySnapshot {
  unsoldUnits: number;
  /** What you have tied up in unsold stock, at cost. */
  capitalAtCost: number;
  /** What that stock would bring at current list prices. */
  potentialRevenue: number;
  /** Unsold items with no listing anywhere — dead weight. */
  unlisted: number;
  listedActive: number;
  /** Unsold items bought more than 90 days ago. */
  agingOver90d: number;
}

export interface TimePoint {
  date: string;
  label: string;
  revenue: number;
  profit: number;
}

export interface MarketplaceSlice {
  marketplace: Marketplace;
  label: string;
  revenue: number;
  profit: number;
  units: number;
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

export async function getKpis(days = 30): Promise<Kpis> {
  const now = Date.now();
  const windowStart = new Date(now - days * DAY);
  const priorStart = new Date(now - 2 * days * DAY);

  const [current, prior] = await Promise.all([
    prisma.sale.findMany({
      where: { soldAt: { gte: windowStart } },
      include: { item: { select: { purchaseDate: true } } },
    }),
    prisma.sale.findMany({
      where: { soldAt: { gte: priorStart, lt: windowStart } },
      select: {
        salePrice: true,
        shippingCharged: true,
        marketplaceFees: true,
        paymentFees: true,
        shippingCost: true,
        otherCosts: true,
        costBasis: true,
      },
    }),
  ]);

  const money = current.map(computeSaleMoney);
  const revenue = sumMoney(money.map((m) => m.gross));
  const profit = sumMoney(money.map((m) => m.profit));

  const priorMoney = prior.map(computeSaleMoney);
  const priorRevenue = sumMoney(priorMoney.map((m) => m.gross));
  const priorProfit = sumMoney(priorMoney.map((m) => m.profit));

  const unitsSold = current.reduce((n, s) => n + s.quantity, 0);

  // Only items with a recorded purchase date can contribute a holding time.
  const holdTimes = current
    .filter((s) => s.item?.purchaseDate)
    .map((s) => (s.soldAt.getTime() - s.item!.purchaseDate!.getTime()) / DAY)
    .filter((d) => d >= 0);

  return {
    revenue,
    profit,
    margin: toCents(revenue) === 0 ? null : toCents(profit) / toCents(revenue),
    unitsSold,
    avgSalePrice: unitsSold === 0 ? null : round2(revenue / unitsSold),
    avgDaysToSell:
      holdTimes.length === 0
        ? null
        : Math.round(holdTimes.reduce((a, b) => a + b, 0) / holdTimes.length),
    revenueDelta: pctChange(revenue, priorRevenue),
    profitDelta: pctChange(profit, priorProfit),
  };
}

export async function getInventorySnapshot(): Promise<InventorySnapshot> {
  const items = await prisma.item.findMany({
    where: { status: { notIn: ['ARCHIVED'] } },
    select: {
      quantity: true,
      quantitySold: true,
      costBasis: true,
      listPrice: true,
      purchaseDate: true,
      status: true,
      listings: { select: { status: true } },
    },
  });

  const ninetyDaysAgo = Date.now() - 90 * DAY;

  let unsoldUnits = 0;
  let capitalC = 0;
  let potentialC = 0;
  let unlisted = 0;
  let listedActive = 0;
  let agingOver90d = 0;

  for (const item of items) {
    const remaining = Math.max(0, item.quantity - item.quantitySold);
    if (remaining === 0) continue;

    unsoldUnits += remaining;
    capitalC += toCents(item.costBasis) * remaining;
    potentialC += toCents(item.listPrice ?? 0) * remaining;

    const live = item.listings.some((l) => l.status === 'ACTIVE');
    if (live) listedActive += 1;
    else if (item.listings.length === 0) unlisted += 1;

    if (item.purchaseDate && item.purchaseDate.getTime() < ninetyDaysAgo) {
      agingOver90d += 1;
    }
  }

  return {
    unsoldUnits,
    capitalAtCost: fromCents(capitalC),
    potentialRevenue: fromCents(potentialC),
    unlisted,
    listedActive,
    agingOver90d,
  };
}

/**
 * Revenue and profit bucketed over time. Buckets are weekly beyond ~10 weeks
 * so a 90-day view doesn't render 90 unreadable points.
 */
export async function getTimeSeries(days = 90): Promise<TimePoint[]> {
  const start = new Date(Date.now() - days * DAY);
  const sales = await prisma.sale.findMany({
    where: { soldAt: { gte: start } },
    orderBy: { soldAt: 'asc' },
  });

  const weekly = days > 45;
  const buckets = new Map<string, { revenueC: number; profitC: number; date: Date }>();

  // Pre-seed every bucket so gaps render as zero rather than closing up.
  const step = weekly ? 7 : 1;
  for (let offset = days; offset >= 0; offset -= step) {
    const d = bucketStart(new Date(Date.now() - offset * DAY), weekly);
    buckets.set(d.toISOString().slice(0, 10), { revenueC: 0, profitC: 0, date: d });
  }

  for (const sale of sales) {
    const d = bucketStart(sale.soldAt, weekly);
    const key = d.toISOString().slice(0, 10);
    const bucket = buckets.get(key) ?? { revenueC: 0, profitC: 0, date: d };
    const money = computeSaleMoney(sale);
    bucket.revenueC += toCents(money.gross);
    bucket.profitC += toCents(money.profit);
    buckets.set(key, bucket);
  }

  return [...buckets.values()]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((b) => ({
      date: b.date.toISOString().slice(0, 10),
      label: b.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      revenue: fromCents(b.revenueC),
      profit: fromCents(b.profitC),
    }));
}

function bucketStart(date: Date, weekly: boolean): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  if (weekly) d.setDate(d.getDate() - d.getDay());
  return d;
}

export async function getMarketplaceBreakdown(days = 90): Promise<MarketplaceSlice[]> {
  const { MARKETPLACE_LABELS } = await import('./enums');
  const start = new Date(Date.now() - days * DAY);

  const sales = await prisma.sale.findMany({ where: { soldAt: { gte: start } } });

  const byMarketplace = new Map<string, { revenueC: number; profitC: number; units: number }>();
  for (const sale of sales) {
    const money = computeSaleMoney(sale);
    const row = byMarketplace.get(sale.marketplace) ?? { revenueC: 0, profitC: 0, units: 0 };
    row.revenueC += toCents(money.gross);
    row.profitC += toCents(money.profit);
    row.units += sale.quantity;
    byMarketplace.set(sale.marketplace, row);
  }

  return [...byMarketplace.entries()]
    .map(([marketplace, v]) => ({
      marketplace: marketplace as Marketplace,
      label: MARKETPLACE_LABELS[marketplace as Marketplace] ?? marketplace,
      revenue: fromCents(v.revenueC),
      profit: fromCents(v.profitC),
      units: v.units,
    }))
    .sort((a, b) => b.profit - a.profit);
}

export interface TopItem {
  id: string;
  title: string;
  sku: string;
  marketplace: string;
  soldAt: Date;
  gross: number;
  profit: number;
  margin: number | null;
}

export async function getTopSales(limit = 6, days = 90): Promise<TopItem[]> {
  const start = new Date(Date.now() - days * DAY);
  const sales = await prisma.sale.findMany({
    where: { soldAt: { gte: start } },
    include: { item: { select: { id: true, title: true, sku: true } } },
  });

  return sales
    .map((s) => {
      const money = computeSaleMoney(s);
      return {
        id: s.item.id,
        title: s.item.title,
        sku: s.item.sku,
        marketplace: s.marketplace,
        soldAt: s.soldAt,
        gross: money.gross,
        profit: money.profit,
        margin: money.margin,
      };
    })
    .sort((a, b) => b.profit - a.profit)
    .slice(0, limit);
}

/** Unsold items ranked by how long the money has been tied up. */
export async function getAgingInventory(limit = 6) {
  const items = await prisma.item.findMany({
    where: {
      status: { in: ['DRAFT', 'READY', 'ACTIVE'] },
      purchaseDate: { not: null },
    },
    select: {
      id: true,
      sku: true,
      title: true,
      costBasis: true,
      listPrice: true,
      purchaseDate: true,
      status: true,
      quantity: true,
      quantitySold: true,
      listings: { select: { marketplace: true, status: true } },
    },
    orderBy: { purchaseDate: 'asc' },
    take: limit * 2,
  });

  return items
    .filter((i) => i.quantity - i.quantitySold > 0)
    .slice(0, limit)
    .map((i) => ({
      ...i,
      daysHeld: Math.floor((Date.now() - i.purchaseDate!.getTime()) / DAY),
      liveOn: i.listings.filter((l) => l.status === 'ACTIVE').length,
    }));
}
