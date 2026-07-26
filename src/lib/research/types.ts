/**
 * Price research: finding what an item actually sells for.
 *
 * ── An important limitation, stated up front ──────────────────────────────
 *
 * eBay's public **Browse API** returns only *currently active* listings. Active
 * asking prices are what sellers *hope* to get, which skews high — the items
 * still sitting there are disproportionately the overpriced ones.
 *
 * True **sold** prices come from the Marketplace Insights API, which is a
 * limited-release product: you must apply to eBay and be granted access to the
 * `buy.marketplace.insights` scope. Most developer accounts do not have it.
 * (The old Finding API `findCompletedItems` call that guides still reference
 * was retired, so it is not an alternative.)
 *
 * This module therefore reports both, and always labels which is which:
 *   - `active` comps work for everyone with eBay app keys.
 *   - `sold` comps populate only if your keys have Insights access; otherwise
 *     the provider reports `soldAvailable: false` and the UI says so plainly
 *     rather than passing asking prices off as sold prices.
 *
 * You can also enter sold comps by hand on the item page, which is what most
 * resellers end up doing.
 */

export interface CompRecord {
  marketplace: string;
  title: string;
  price: number;
  shipping: number;
  condition: string | null;
  isSold: boolean;
  soldAt: Date | null;
  url: string | null;
  imageUrl: string | null;
}

export interface CompStats {
  count: number;
  median: number | null;
  low: number | null;
  high: number | null;
  /** 25th and 75th percentile — a more honest "typical range" than min/max. */
  p25: number | null;
  p75: number | null;
}

export interface ResearchResult {
  query: string;
  comps: CompRecord[];
  active: CompStats;
  sold: CompStats;
  /**
   * False when the credentials in use can't read sold data. The UI must not
   * present active-listing statistics as if they were sold prices.
   */
  soldAvailable: boolean;
  /** Sold ÷ (sold + active). Null unless real sold data was returned. */
  sellThrough: number | null;
  /** Human-readable explanation shown next to the numbers. */
  notes: string[];
}

export interface ResearchProvider {
  readonly id: string;
  readonly label: string;
  isConfigured(): boolean;
  research(query: string, options?: { condition?: string; limit?: number }): Promise<ResearchResult>;
}
