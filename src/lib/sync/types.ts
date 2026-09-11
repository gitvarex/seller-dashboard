import type { Marketplace } from '../enums';

/**
 * The normalized shape every import source produces.
 *
 * eBay's Fulfillment API and a Mercari CSV describe the same event in wildly
 * different vocabularies; both get mapped to this before anything touches the
 * database, so the matching, dedupe, and ledger logic is written once.
 */

export interface ImportedLineItem {
  /** Our SKU if the marketplace carried it. The strongest matching signal. */
  sku: string | null;
  title: string;
  quantity: number;
  /** Line total for this item, excluding shipping and tax. */
  price: number;
  /** Marketplace's own line ID, used to build a stable per-row dedupe key. */
  externalLineId?: string | null;
}

export interface ImportedOrder {
  marketplace: Marketplace;
  /** The marketplace's order ID. Must be stable across re-syncs. */
  externalOrderId: string;
  orderNumber?: string | null;
  soldAt: Date;

  lineItems: ImportedLineItem[];

  /** Order-level money. Split across line items proportionally by value. */
  shippingCharged: number;
  taxCollected: number;
  /**
   * Real fees when the source reports them. eBay's API does; most CSVs do.
   * Null means "unknown" — the pipeline estimates and flags it, rather than
   * silently recording zero fees and overstating profit.
   */
  marketplaceFees: number | null;
  paymentFees: number | null;
  shippingCost: number | null;
  /** Seller costs that aren't fees or postage — Depop's boosting spend. */
  otherCosts: number | null;

  buyerName?: string | null;
  buyerLocation?: string | null;

  /** Original payload, stored for diagnosing a bad mapping later. */
  raw: unknown;
}

export type ImportSource = 'EBAY_API' | 'CSV';

export interface ImportWarning {
  /** Which order the warning is about, for the results table. */
  order: string;
  message: string;
}

export interface ImportResult {
  ordersSeen: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  warnings: ImportWarning[];
  /** Items conjured because no inventory matched — they have no cost basis. */
  placeholdersCreated: number;
  syncRunId: string;
}
