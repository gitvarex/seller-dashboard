import type { Marketplace } from './enums';

/**
 * All money in this app is stored as a Float number of dollars. Float dollars
 * drift once you start summing hundreds of rows, so every aggregate goes
 * through cents: convert in, add as integers, convert out.
 */

export function toCents(dollars: number): number {
  return Math.round((Number.isFinite(dollars) ? dollars : 0) * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Sum dollar amounts without accumulating float error. */
export function sumMoney(values: readonly number[]): number {
  return fromCents(values.reduce((acc, v) => acc + toCents(v), 0));
}

export function round2(value: number): number {
  return fromCents(toCents(value));
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const usdCompact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

export function formatMoney(value: number | null | undefined): string {
  return usd.format(Number.isFinite(value as number) ? (value as number) : 0);
}

/** Compact form for tight stat tiles: $1.2K above five figures. */
export function formatMoneyCompact(value: number | null | undefined): string {
  const n = Number.isFinite(value as number) ? (value as number) : 0;
  return Math.abs(n) >= 10_000 ? usdCompact.format(n) : usd.format(n);
}

const usdWhole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

/**
 * Axis ticks: whole dollars, compact past five figures. Cents on an axis are
 * noise — the tick's job is to give the eye a scale, not a precise reading.
 */
export function formatAxisMoney(value: number | null | undefined): string {
  const n = Number.isFinite(value as number) ? (value as number) : 0;
  return Math.abs(n) >= 10_000 ? usdCompact.format(n) : usdWhole.format(n);
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

/**
 * Default marketplace take rates, used only to *pre-fill* the fee fields when
 * you log a sale by hand. Real fees vary by category, store subscription, and
 * promoted-listing spend, so these are a starting estimate — the recorded sale
 * always uses whatever number you actually confirm.
 *
 * Rates as published for US sellers; verify against your own payout reports.
 */
export const FEE_DEFAULTS: Record<
  Marketplace,
  { finalValueRate: number; fixedFee: number; paymentRate: number; note: string }
> = {
  EBAY: {
    finalValueRate: 0.1335,
    fixedFee: 0.4,
    paymentRate: 0,
    note: 'Most categories ~13.35% + $0.40/order. Payment processing is folded into the final value fee.',
  },
  MERCARI: {
    finalValueRate: 0.1,
    fixedFee: 0.5,
    paymentRate: 0.0299,
    note: '10% selling fee + 2.9% + $0.50 payment processing.',
  },
  FACEBOOK: {
    finalValueRate: 0.05,
    fixedFee: 0,
    paymentRate: 0,
    note: '5% per shipped order ($0.40 minimum). Local pickup is free.',
  },
  POSHMARK: {
    finalValueRate: 0.2,
    fixedFee: 0,
    paymentRate: 0,
    note: '20% for sales $15+, flat $2.95 under $15.',
  },
  DEPOP: {
    finalValueRate: 0.1,
    fixedFee: 0,
    paymentRate: 0.033,
    note: '10% selling fee + ~3.3% + $0.45 payment processing.',
  },
};

/** Estimate fees for a gross amount so the sale form starts close to reality. */
export function estimateFees(
  marketplace: Marketplace,
  grossAmount: number,
): { marketplaceFees: number; paymentFees: number } {
  const cfg = FEE_DEFAULTS[marketplace] ?? FEE_DEFAULTS.EBAY;
  return {
    marketplaceFees: round2(grossAmount * cfg.finalValueRate + cfg.fixedFee),
    paymentFees: round2(grossAmount * cfg.paymentRate),
  };
}

export interface SaleMoneyInput {
  salePrice: number;
  shippingCharged?: number;
  marketplaceFees?: number;
  paymentFees?: number;
  shippingCost?: number;
  otherCosts?: number;
  costBasis?: number;
}

export interface SaleMoney {
  /** What the buyer paid you, excluding sales tax (which is never your money). */
  gross: number;
  /** Everything the marketplace and processor took. */
  fees: number;
  /** What you actually shipped and packed for. */
  costs: number;
  /** Gross minus fees and shipping — cash landed, before cost of goods. */
  netProceeds: number;
  /** Net proceeds minus what the item cost you. The real number. */
  profit: number;
  /** Profit as a share of gross. Null when gross is zero. */
  margin: number | null;
  /** Profit as a share of cost basis. Null when the item was free. */
  roi: number | null;
}

export function computeSaleMoney(sale: SaleMoneyInput): SaleMoney {
  const grossC = toCents(sale.salePrice) + toCents(sale.shippingCharged ?? 0);
  const feesC = toCents(sale.marketplaceFees ?? 0) + toCents(sale.paymentFees ?? 0);
  const costsC = toCents(sale.shippingCost ?? 0) + toCents(sale.otherCosts ?? 0);
  const cogsC = toCents(sale.costBasis ?? 0);

  const netProceedsC = grossC - feesC - costsC;
  const profitC = netProceedsC - cogsC;

  return {
    gross: fromCents(grossC),
    fees: fromCents(feesC),
    costs: fromCents(costsC),
    netProceeds: fromCents(netProceedsC),
    profit: fromCents(profitC),
    margin: grossC === 0 ? null : profitC / grossC,
    roi: cogsC === 0 ? null : profitC / cogsC,
  };
}

/**
 * Break-even list price: what you must charge so that after estimated fees and
 * shipping you recover cost basis exactly.
 *
 * gross - gross*rate - fixed - shipping - cost = 0  =>  gross = (fixed + shipping + cost) / (1 - rate)
 */
export function breakEvenPrice(
  marketplace: Marketplace,
  costBasis: number,
  shippingCost = 0,
): number {
  const cfg = FEE_DEFAULTS[marketplace] ?? FEE_DEFAULTS.EBAY;
  const rate = cfg.finalValueRate + cfg.paymentRate;
  if (rate >= 1) return Number.POSITIVE_INFINITY;
  return round2((cfg.fixedFee + shippingCost + costBasis) / (1 - rate));
}

/** Projected profit if an item sells at `price`, using default fee estimates. */
export function projectProfit(
  marketplace: Marketplace,
  price: number,
  costBasis: number,
  shippingCost = 0,
): SaleMoney {
  const { marketplaceFees, paymentFees } = estimateFees(marketplace, price);
  return computeSaleMoney({
    salePrice: price,
    marketplaceFees,
    paymentFees,
    shippingCost,
    costBasis,
  });
}

/** Median of a numeric list. Returns null for an empty list. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? round2((sorted[mid - 1] + sorted[mid]) / 2)
    : round2(sorted[mid]);
}
