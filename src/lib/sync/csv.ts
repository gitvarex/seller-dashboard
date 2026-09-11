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
  { key: 'soldAtTime', label: 'Time of sale', required: false, kind: 'text' },
  { key: 'title', label: 'Item title', required: true, kind: 'text' },
  { key: 'salePrice', label: 'Sale price', required: true, kind: 'money' },
  { key: 'sku', label: 'SKU / custom label', required: false, kind: 'text' },
  { key: 'quantity', label: 'Quantity', required: false, kind: 'number' },
  { key: 'shippingCharged', label: 'Shipping charged to buyer', required: false, kind: 'money' },
  { key: 'taxCollected', label: 'Sales tax collected', required: false, kind: 'money' },
  { key: 'marketplaceFees', label: 'Selling fees', required: false, kind: 'money' },
  { key: 'paymentFees', label: 'Payment processing fees', required: false, kind: 'money' },
  { key: 'shippingCost', label: 'Postage you paid', required: false, kind: 'money' },
  { key: 'otherCosts', label: 'Other seller costs', required: false, kind: 'money' },
  { key: 'refundedAmount', label: 'Refunded to buyer', required: false, kind: 'money' },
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
  // Only used to tell same-day orders apart when an export has no order id.
  soldAtTime: ['time of sale', 'sale time', 'time'],
  title: ['item title', 'title', 'item name', 'listing title', 'product', 'description of item'],
  salePrice: ['sold for', 'item price', 'sale price', 'price', 'item subtotal', 'gross amount', 'sold price'],
  sku: ['custom label', 'sku', 'item id', 'seller sku'],
  quantity: ['quantity', 'qty', 'units'],
  shippingCharged: ['shipping and handling', 'shipping charged', 'buyer paid shipping', 'shipping price', 'postage charged'],
  taxCollected: ['tax', 'sales tax', 'collected tax'],
  marketplaceFees: ['final value fee', 'selling fee', 'marketplace fee', 'commission', 'fees', 'seller fee'],
  paymentFees: ['payment processing', 'processing fee', 'payment fee', 'transaction fee'],
  shippingCost: ['shipping cost', 'label cost', 'postage cost', 'shipping label', 'you paid shipping'],
  otherCosts: ['boosting fee', 'promotion', 'advertising', 'ad fee', 'other cost'],
  refundedAmount: ['refunded to buyer', 'refund amount', 'refunded'],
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
  Record<
    Marketplace,
    {
      hints?: Partial<Record<ImportFieldKey, string[]>>;
      /** Fields that must stay unmapped here. */
      blocked?: ImportFieldKey[];
      /** Columns no field may claim, normalized. */
      blockedColumns?: string[];
      /** Export has no order id; derive a stable one from the row. */
      deriveOrderId?: boolean;
    }
  >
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

  DEPOP: {
    hints: {
      // No title column: the listing's copy lives in Description, whose first
      // line is the title and the rest the body. See TITLE_FIRST_LINE.
      title: ['description'],
      // Depop dropped US seller fees, so this column is all zeroes — but map
      // it anyway rather than leaving the field to a looser guess.
      marketplaceFees: ['depop fee'],
      paymentFees: ['depop payments fee'],
      // USPS Cost is what Depop charged the seller for the label. It is zero
      // whenever Depop supplies the label, which is the normal case; mapped so
      // that a run where they do charge is captured.
      shippingCost: ['usps cost'],
      otherCosts: ['boosting fee'],
      refundedAmount: ['refunded to buyer amount'],
      soldAtTime: ['time of sale'],
      buyerName: ['buyer'],
      buyerLocation: ['state'],
    },
    // Charged to the buyer on top of the sale price. It is Depop's revenue,
    // never the seller's cost, and mapping it as a selling fee understates
    // profit by the whole amount.
    blockedColumns: ['buyer marketplace fee'],
    // "Buyer shipping cost" is the buyer paying Depop for postage, in exchange
    // for which Depop issues the seller a label. The seller neither pays for
    // the label nor receives that money, so it is not revenue — the same
    // arrangement as Mercari, despite Depop's Total column including it
    // (Total is what the buyer paid, not what the seller is owed).
    //
    // Worth knowing: the payment fee is charged on that Total, so a seller
    // does pay a processing fee on postage money they never see.
    blocked: ['shippingCharged'],
    // Depop's export carries no order or transaction id at all, so one is
    // derived; see synthesizeOrderId.
    deriveOrderId: true,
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

/**
 * The title out of a description field.
 *
 * Depop has no title column — the listing's copy is one field whose first line
 * is the title and whose remainder is the body. Taking the whole thing would
 * put a paragraph in every row of the sales table and make title matching
 * useless, so the first non-empty line is the title and the rest is dropped.
 */
export function firstLine(value: string): string {
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return value.trim();
}

/** Long enough to be a real title, short enough not to be the whole listing. */
const TITLE_SENTENCE_MIN = 20;
const TITLE_BLOB_THRESHOLD = 90;

/**
 * A usable title out of a free-text description field.
 *
 * The first line is the title in a well-formed description. Some sellers type
 * the title and the body as one unbroken paragraph, though, and 200 characters
 * of sales patter is not a title: it reads badly in the sales table and it
 * defeats matching a later sale of the same product by title. So when there is
 * no line break to go on and the text is long, the first sentence stands in.
 *
 * Only applied to run-on text: a normal title that happens to contain a full
 * stop ("Nike Air Max sz 10.5") is under the threshold and comes back whole.
 */
export function titleFromDescription(value: string): string {
  const line = firstLine(value);
  if (line.length <= TITLE_BLOB_THRESHOLD) return line;

  const sentenceEnd = line.search(/[.!?]\s/);
  if (sentenceEnd >= TITLE_SENTENCE_MIN) return line.slice(0, sentenceEnd).trim();
  return line;
}

/**
 * A stable order key for exports that carry no id.
 *
 * Idempotency is the whole reason the importer insists on an order id: it is
 * what lets you re-download an overlapping period without duplicating every
 * sale. Depop ships no id of any kind, so one is derived from the parts of the
 * row that identify the *order* — when it happened and who bought — which are
 * the same in every export of the same period.
 *
 * Deliberately order-level rather than row-level: a Depop bundle is several
 * rows sharing a timestamp and buyer, with the order's money on the first row
 * only. Keying them together lets mergeByOrderId reassemble the order and
 * spread that money across its line items, instead of booking one row with all
 * the fees and the rest with none.
 */
function synthesizeOrderId(row: Record<string, string>, mapping: ColumnMapping): string | null {
  const parts = [
    mapping.soldAt ? row[mapping.soldAt] : '',
    mapping.soldAtTime ? row[mapping.soldAtTime] : '',
    mapping.buyerName ? row[mapping.buyerName] : '',
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  if (parts.length === 0) return null;

  // Short, stable, and readable enough to trace back to a row by eye.
  let hash = 0;
  const joined = parts.join('|').toLowerCase();
  for (let i = 0; i < joined.length; i += 1) {
    hash = (hash * 31 + joined.charCodeAt(i)) | 0;
  }
  return `derived-${Math.abs(hash).toString(36)}`;
}

/**
 * True when this marketplace's export carries no order id and one is derived
 * from the row instead.
 *
 * The importer treats an order id as required — it is what makes re-importing
 * an overlapping period safe. Where it is derived, the requirement is met
 * without a column to map, and the UI must not demand one.
 */
export function derivesOrderId(marketplace: Marketplace): boolean {
  return MARKETPLACE_HINTS[marketplace]?.deriveOrderId === true;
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
  const blockedColumns = new Set(overrides?.blockedColumns ?? []);

  for (const field of IMPORT_FIELDS) {
    if (blocked.has(field.key)) continue;

    // Marketplace hints first: they encode what a column means here, which
    // beats a generic name match.
    const hints = [...(overrides?.hints?.[field.key] ?? []), ...HEADER_HINTS[field.key]];

    // A text field must never land on a column that announces itself as money.
    const eligible = normalized.filter((h) => {
      if (taken.has(h.raw)) return false;
      if (blockedColumns.has(h.norm)) return false;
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

function formatUsd(n: number): string {
  return `$${n.toFixed(2)}`;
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
  const overrides = MARKETPLACE_HINTS[marketplace];

  const get = (row: Record<string, string>, key: ImportFieldKey): string | undefined => {
    const column = mapping[key];
    return column ? row[column] : undefined;
  };

  rows.forEach((row, i) => {
    const rowNumber = i + 2; // +1 for zero-index, +1 for the header line

    // A description column carries the title on its first line; a real title
    // column is a single line anyway, so this is safe either way.
    const title = titleFromDescription(get(row, 'title') ?? '').slice(0, 200);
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

    // A refund that returns the whole sale price is not revenue. Importing it
    // as one would inflate takings and then ask for a cost on stock that came
    // back. Partial refunds stay, since the sale did happen.
    const refunded = mapping.refundedAmount ? parseMoney(get(row, 'refundedAmount')) : 0;
    if (refunded > 0 && refunded >= salePrice) {
      rejected.push({
        row: rowNumber,
        reason: `Fully refunded (${formatUsd(refunded)} back to the buyer) — skipped so it doesn't count as a sale.`,
      });
      return;
    }

    // Most exports carry an order id. Depop carries none, so derive one from
    // the row; see synthesizeOrderId.
    const rawOrderId =
      get(row, 'externalOrderId')?.trim() ||
      (overrides?.deriveOrderId ? synthesizeOrderId(row, mapping) : null);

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
    const otherCol = mapping.otherCosts;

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
      otherCosts: otherCol ? Math.abs(parseMoney(get(row, 'otherCosts'))) : null,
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
    if (order.otherCosts !== null) {
      existing.otherCosts = Math.max(existing.otherCosts ?? 0, order.otherCosts);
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
