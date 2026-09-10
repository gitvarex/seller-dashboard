import Papa from 'papaparse';
import type { Marketplace } from '../enums';
import { round2 } from '../money';
import type { ImportedOrder } from './types';

/**
 * CSV import — the universal path.
 *
 * Every marketplace lets you download your sales history, and for Mercari,
 * Poshmark, Depop, and Facebook it's the only way to get it. eBay users need
 * it too for history older than the Fulfillment API will serve.
 *
 * Marketplace export formats change without notice, so nothing here trusts a
 * preset blindly: presets are *suggestions* that pre-fill a mapping UI, and
 * the seller confirms the columns against a live preview before anything is
 * written.
 */

/** The fields an import can populate. `required` ones must be mapped. */
export const IMPORT_FIELDS = [
  { key: 'externalOrderId', label: 'Order ID', required: true, kind: 'text' },
  { key: 'soldAt', label: 'Sale date', required: true, kind: 'date' },
  { key: 'title', label: 'Item title', required: true, kind: 'text' },
  { key: 'salePrice', label: 'Sale price', required: true, kind: 'money' },
  { key: 'sku', label: 'SKU / custom label', required: false, kind: 'text' },
  { key: 'quantity', label: 'Quantity', required: false, kind: 'number' },
  { key: 'shippingCharged', label: 'Shipping charged to buyer', required: false, kind: 'money' },
  { key: 'taxCollected', label: 'Sales tax collected', required: false, kind: 'money' },
  { key: 'marketplaceFees', label: 'Selling fees', required: false, kind: 'money' },
  { key: 'paymentFees', label: 'Payment processing fees', required: false, kind: 'money' },
  { key: 'shippingCost', label: 'Postage you paid', required: false, kind: 'money' },
  { key: 'buyerName', label: 'Buyer', required: false, kind: 'text' },
  { key: 'buyerLocation', label: 'Buyer location', required: false, kind: 'text' },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]['key'];
export type ColumnMapping = Partial<Record<ImportFieldKey, string>>;

/**
 * Candidate header names per field, per marketplace. Matching is fuzzy
 * (case/space/punctuation-insensitive substring), so small format changes
 * still land.
 */
const HEADER_HINTS: Record<ImportFieldKey, string[]> = {
  externalOrderId: ['order number', 'order id', 'orderid', 'transaction id', 'sales record'],
  soldAt: ['sale date', 'sold date', 'date sold', 'order date', 'purchase date', 'date', 'created'],
  title: ['item title', 'title', 'item name', 'listing title', 'product', 'description of item'],
  salePrice: ['sold for', 'item price', 'sale price', 'price', 'item subtotal', 'gross amount', 'sold price'],
  sku: ['custom label', 'sku', 'item id', 'seller sku'],
  quantity: ['quantity', 'qty', 'units'],
  shippingCharged: ['shipping and handling', 'shipping charged', 'buyer paid shipping', 'shipping price', 'postage charged'],
  taxCollected: ['tax', 'sales tax', 'collected tax'],
  marketplaceFees: ['final value fee', 'selling fee', 'marketplace fee', 'commission', 'fees', 'seller fee'],
  paymentFees: ['payment processing', 'processing fee', 'payment fee', 'transaction fee'],
  shippingCost: ['shipping cost', 'label cost', 'postage cost', 'shipping label', 'you paid shipping'],
  buyerName: ['buyer', 'buyer username', 'buyer name', 'customer'],
  buyerLocation: ['buyer state', 'ship to state', 'buyer city', 'ship to city', 'location'],
};

/**
 * Marketplace-specific overrides, applied before the generic hints.
 *
 * Generic matching gets the common cases, but export formats disagree about
 * what a column *means*, not just what it's called, and getting that wrong is
 * worse than leaving a field blank.
 *
 * `blocked` marks a field that must stay unmapped for this marketplace even
 * though a plausible-looking column exists.
 */
const MARKETPLACE_HINTS: Partial<
  Record<Marketplace, { hints?: Partial<Record<ImportFieldKey, string[]>>; blocked?: ImportFieldKey[] }>
> = {
  MERCARI: {
    hints: {
      // Mercari's report has no order number. The listing's Item Id is one row
      // per sale and unique across the file, so it is the stable dedupe key.
      externalOrderId: ['item id'],
      // What Mercari charged *the seller* for the label, distinct from what
      // the buyer paid.
      shippingCost: ['seller shipping fee'],
      buyerLocation: ['shipped to state'],
    },
    // "Buyer Shipping Fee" is money the buyer paid Mercari for the label. It
    // never reaches the seller — Mercari's own Net Seller Proceeds column is
    // item price minus selling fee minus seller shipping, with buyer shipping
    // nowhere in it. Counting it as revenue overstates profit by the whole
    // shipping bill, so this field stays unmapped for Mercari.
    blocked: ['shippingCharged'],
  },
};

/**
 * Columns whose names say they hold money. A text field that latches onto one
 * of these produces nonsense — "Buyer" matching "Buyer Shipping Fee" writes
 * 4.99 into the buyer's name.
 */
const MONEY_WORDS = [
  'fee',
  'price',
  'cost',
  'amount',
  'tax',
  'total',
  'proceeds',
  'subtotal',
  'discount',
  // "... Charged to Buyer" / "Buyer Paid ..." name a sum of money, however
  // much the word "buyer" in them looks like a buyer's name.
  'charged',
  'paid',
];

export interface CsvPreset {
  marketplace: Marketplace;
  label: string;
  /** Where the seller finds the file. */
  where: string;
}

export const CSV_PRESETS: CsvPreset[] = [
  {
    marketplace: 'EBAY',
    label: 'eBay',
    where: 'Seller Hub → Orders → Download report, or My eBay → Sold → Download.',
  },
  {
    marketplace: 'MERCARI',
    label: 'Mercari',
    where: 'mercari.com → My page → Sales report / transaction history CSV.',
  },
  {
    marketplace: 'POSHMARK',
    label: 'Poshmark',
    where: 'Account Settings → My Sales Report → pick a year → emailed CSV.',
  },
  {
    marketplace: 'DEPOP',
    label: 'Depop',
    where: 'Depop → Settings → Your data → request a sales export.',
  },
  {
    marketplace: 'FACEBOOK',
    label: 'Facebook Marketplace',
    where:
      'Commerce Manager → Payouts → export. Local-pickup sales are not in any export; add those by hand.',
  },
];

/**
 * A trailing totals/footer line rather than a sale.
 *
 * Keyed on the first cell's wording plus the row being mostly empty, so a real
 * item legitimately titled "Totals binder" isn't discarded.
 */
function isSummaryRow(cells: string[]): boolean {
  const first = String(cells[0] ?? '').trim().toLowerCase();
  if (!first) return false;
  const populated = cells.filter((c) => String(c ?? '').trim()).length;
  const looksLikeFooter =
    /^(totals?|grand total|sum)\b[:\s]*$/.test(first) || /^report generated/.test(first);
  return looksLikeFooter && populated < cells.length;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Best-effort mapping from a file's headers. Always shown to the user to confirm. */
export function guessMapping(headers: string[], marketplace?: Marketplace): ColumnMapping {
  const normalized = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const mapping: ColumnMapping = {};
  const taken = new Set<string>();

  const overrides = marketplace ? MARKETPLACE_HINTS[marketplace] : undefined;
  const blocked = new Set<ImportFieldKey>(overrides?.blocked ?? []);

  for (const field of IMPORT_FIELDS) {
    if (blocked.has(field.key)) continue;

    // Marketplace hints first: they encode what a column means here, which
    // beats a generic name match.
    const hints = [...(overrides?.hints?.[field.key] ?? []), ...HEADER_HINTS[field.key]];

    // A text field must never land on a column that announces itself as money.
    const eligible = normalized.filter((h) => {
      if (taken.has(h.raw)) return false;
      if (field.kind !== 'text') return true;
      return !MONEY_WORDS.some((w) => h.norm.includes(w));
    });

    // Exact normalized match first, then substring — "Sold For" should not
    // lose to "Sold For Currency" just because it appears later.
    const exact = eligible.find((h) => hints.some((hint) => h.norm === hint));
    const partial = exact ?? eligible.find((h) => hints.some((hint) => h.norm.includes(hint)));

    if (partial) {
      mapping[field.key] = partial.raw;
      taken.add(partial.raw);
    }
  }

  return mapping;
}

/** Strip currency symbols, thousands separators, and parentheses-negatives. */
export function parseMoney(value: string | undefined | null): number {
  if (value == null) return 0;
  const raw = String(value).trim();
  if (!raw) return 0;

  const negative = /^\(.*\)$/.test(raw) || raw.startsWith('-');
  const digits = raw.replace(/[()]/g, '').replace(/[^0-9.]/g, '');
  const n = Number.parseFloat(digits);
  if (!Number.isFinite(n)) return 0;

  return round2(negative ? -Math.abs(n) : n);
}

/**
 * Marketplace exports use every date format there is. Try ISO first (
 * unambiguous), then explicit day/month orders, then fall back to Date.parse.
 */
export function parseDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // US-style M/D/Y, which is what most US marketplace exports emit.
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(raw);
  if (slash) {
    const [, a, b, c] = slash;
    const year = c.length === 2 ? 2000 + Number(c) : Number(c);
    const month = Number(a);
    const day = Number(b);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day, 12));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  /** Papaparse's own complaints, e.g. ragged rows. */
  parseErrors: string[];
}

export function parseCsv(text: string): ParsedCsv {
  // Parse headerless first. Marketplace exports routinely prepend banner or
  // summary lines ("Seller ID: myshop,,,,,,"), and those lines carry enough
  // commas to fool a naive "first line is the header" assumption. Working
  // from arrays lets us pick the header row by density instead.
  const result = Papa.parse<string[]>(text, {
    header: false,
    skipEmptyLines: 'greedy',
  });

  const grid = result.data.filter((r) => Array.isArray(r));
  if (grid.length === 0) {
    return { headers: [], rows: [], parseErrors: ['The file has no readable rows.'] };
  }

  // The header is the densest of the first few rows — banners have one or two
  // populated cells, the real header has one per column.
  let headerIndex = 0;
  let bestCount = -1;
  for (let i = 0; i < Math.min(grid.length, 20); i += 1) {
    const nonEmpty = grid[i].filter((c) => String(c ?? '').trim()).length;
    if (nonEmpty > bestCount) {
      bestCount = nonEmpty;
      headerIndex = i;
    }
  }

  const rawHeaders = grid[headerIndex].map((h) => String(h ?? '').trim());

  // Name the unnamed and de-duplicate, so every column stays addressable.
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h, i) => {
    const base = h || `Column ${i + 1}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base} (${n + 1})`;
  });

  const rows: Record<string, string>[] = [];
  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const cells = grid[i];
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    // Exports append their own footer — Mercari ends with a "Totals:" line and
    // a "Report generated on:" line. Counting those as sales would put two
    // failures in every import report.
    if (isSummaryRow(cells)) continue;

    const row: Record<string, string> = {};
    headers.forEach((h, c) => {
      row[h] = String(cells[c] ?? '').trim();
    });
    rows.push(row);
  }

  return {
    headers,
    rows,
    parseErrors: result.errors.slice(0, 10).map((e) => `Row ${e.row ?? '?'}: ${e.message}`),
  };
}

export interface CsvMapResult {
  orders: ImportedOrder[];
  /** Rows that couldn't be turned into an order, with the reason. */
  rejected: { row: number; reason: string }[];
}

export function mapCsvRows(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  marketplace: Marketplace,
): CsvMapResult {
  const orders: ImportedOrder[] = [];
  const rejected: { row: number; reason: string }[] = [];

  const get = (row: Record<string, string>, key: ImportFieldKey): string | undefined => {
    const column = mapping[key];
    return column ? row[column] : undefined;
  };

  rows.forEach((row, i) => {
    const rowNumber = i + 2; // +1 for zero-index, +1 for the header line

    const title = get(row, 'title')?.trim();
    if (!title) {
      rejected.push({ row: rowNumber, reason: 'No item title.' });
      return;
    }

    const soldAt = parseDate(get(row, 'soldAt'));
    if (!soldAt) {
      rejected.push({
        row: rowNumber,
        reason: `Could not read the sale date ("${get(row, 'soldAt') ?? ''}").`,
      });
      return;
    }

    const salePrice = parseMoney(get(row, 'salePrice'));
    if (salePrice <= 0) {
      rejected.push({
        row: rowNumber,
        reason: `Sale price is zero or unreadable ("${get(row, 'salePrice') ?? ''}").`,
      });
      return;
    }

    const rawOrderId = get(row, 'externalOrderId')?.trim();
    if (!rawOrderId) {
      rejected.push({
        row: rowNumber,
        reason: 'No order ID — without one, re-importing this file would duplicate the sale.',
      });
      return;
    }

    const qtyRaw = get(row, 'quantity');
    const quantity = qtyRaw ? Math.max(1, Math.trunc(Number(qtyRaw)) || 1) : 1;

    // Fees are absolute magnitudes internally; exports often write them
    // negative because they're deductions.
    const feeCol = mapping.marketplaceFees;
    const payCol = mapping.paymentFees;
    const shipCostCol = mapping.shippingCost;

    orders.push({
      marketplace,
      externalOrderId: rawOrderId,
      orderNumber: rawOrderId,
      soldAt,
      lineItems: [
        {
          sku: get(row, 'sku')?.trim() || null,
          title,
          quantity,
          price: salePrice,
        },
      ],
      shippingCharged: Math.abs(parseMoney(get(row, 'shippingCharged'))),
      taxCollected: Math.abs(parseMoney(get(row, 'taxCollected'))),
      marketplaceFees: feeCol ? Math.abs(parseMoney(get(row, 'marketplaceFees'))) : null,
      paymentFees: payCol ? Math.abs(parseMoney(get(row, 'paymentFees'))) : null,
      shippingCost: shipCostCol ? Math.abs(parseMoney(get(row, 'shippingCost'))) : null,
      buyerName: get(row, 'buyerName')?.trim() || null,
      buyerLocation: get(row, 'buyerLocation')?.trim() || null,
      raw: row,
    });
  });

  return { orders, rejected };
}

/**
 * Several exports emit one row per line item of a multi-item order, sharing
 * an order ID. Merge those so order-level fees aren't counted once per row.
 */
export function mergeByOrderId(orders: ImportedOrder[]): ImportedOrder[] {
  const byId = new Map<string, ImportedOrder>();

  for (const order of orders) {
    const existing = byId.get(order.externalOrderId);
    if (!existing) {
      byId.set(order.externalOrderId, {
        ...order,
        lineItems: [...order.lineItems],
      });
      continue;
    }

    existing.lineItems.push(...order.lineItems);
    // Order-level money repeats on every row of the same order in most
    // exports, so take the max rather than summing duplicates.
    existing.shippingCharged = Math.max(existing.shippingCharged, order.shippingCharged);
    existing.taxCollected = Math.max(existing.taxCollected, order.taxCollected);
    if (order.marketplaceFees !== null) {
      existing.marketplaceFees = Math.max(existing.marketplaceFees ?? 0, order.marketplaceFees);
    }
    if (order.paymentFees !== null) {
      existing.paymentFees = Math.max(existing.paymentFees ?? 0, order.paymentFees);
    }
    if (order.shippingCost !== null) {
      existing.shippingCost = Math.max(existing.shippingCost ?? 0, order.shippingCost);
    }
  }

  // Give merged line items stable IDs so the dedupe key doesn't shift if the
  // export reorders rows between downloads.
  for (const order of byId.values()) {
    if (order.lineItems.length > 1) {
      order.lineItems.sort((a, b) => a.title.localeCompare(b.title));
      order.lineItems.forEach((li, i) => {
        li.externalLineId ??= `${i}-${li.sku ?? li.title.slice(0, 24)}`;
      });
    }
  }

  return [...byId.values()];
}
