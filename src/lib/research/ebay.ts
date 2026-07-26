import { getApplicationToken } from '../ebay/auth';
import {
  EbayApiError,
  ebayApiBase,
  ebayMarketplaceId,
  isEbayConfigured,
  toEbayError,
} from '../ebay/config';
import { round2 } from '../money';
import type { CompRecord, CompStats, ResearchProvider, ResearchResult } from './types';

/** eBay condition IDs, so a comp search can be narrowed to like-for-like. */
const CONDITION_FILTER: Record<string, string> = {
  NEW: '1000',
  NEW_OTHER: '1500',
  NEW_WITH_DEFECTS: '1750',
  REFURBISHED: '2000|2010|2020|2030',
  USED_EXCELLENT: '3000',
  USED_GOOD: '3000',
  USED_FAIR: '3000',
  FOR_PARTS: '7000',
};

interface BrowseItemSummary {
  itemId?: string;
  title?: string;
  price?: { value?: string; currency?: string };
  shippingOptions?: { shippingCost?: { value?: string } }[];
  condition?: string;
  itemWebUrl?: string;
  image?: { imageUrl?: string };
  thumbnailImages?: { imageUrl?: string }[];
}

interface InsightsSalesItem {
  title?: string;
  lastSoldPrice?: { value?: string };
  lastSoldDate?: string;
  condition?: string;
  itemWebUrl?: string;
  image?: { imageUrl?: string };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return round2(lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

export function computeStats(prices: number[]): CompStats {
  const sorted = [...prices].sort((a, b) => a - b);
  return {
    count: sorted.length,
    median: percentile(sorted, 0.5),
    low: sorted.length ? round2(sorted[0]) : null,
    high: sorted.length ? round2(sorted[sorted.length - 1]) : null,
    p25: percentile(sorted, 0.25),
    p75: percentile(sorted, 0.75),
  };
}

/**
 * Trim the tails before averaging. A single $1 broken-for-parts listing or a
 * $9,999 fantasy price shouldn't drag the median around on a small sample.
 */
function rejectOutliers(prices: number[]): number[] {
  if (prices.length < 6) return prices;
  const sorted = [...prices].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25)!;
  const q3 = percentile(sorted, 0.75)!;
  const iqr = q3 - q1;
  if (iqr <= 0) return prices;
  return prices.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr);
}

export class EbayResearchProvider implements ResearchProvider {
  readonly id = 'ebay';
  readonly label = 'eBay';

  isConfigured(): boolean {
    return isEbayConfigured();
  }

  async research(
    query: string,
    options: { condition?: string; limit?: number } = {},
  ): Promise<ResearchResult> {
    const limit = Math.min(options.limit ?? 50, 100);
    const notes: string[] = [];

    const token = await getApplicationToken();
    const active = await this.fetchActive(token, query, limit, options.condition);

    let sold: CompRecord[] = [];
    let soldAvailable = false;

    try {
      sold = await this.fetchSold(token, query, limit, options.condition);
      soldAvailable = true;
      if (sold.length === 0) {
        notes.push('No sold listings matched this search in the last 90 days.');
      }
    } catch (err) {
      // Insights is a limited-release API. Not having it is the common case,
      // so it degrades to an explanation rather than a failed request.
      if (err instanceof EbayApiError && (err.status === 403 || err.status === 401)) {
        notes.push(
          'Sold prices need the eBay Marketplace Insights API, which your app keys do not ' +
            'have access to. Apply at developer.ebay.com, or add sold comps by hand below. ' +
            'The figures shown are ASKING prices from active listings, which run high.',
        );
      } else {
        notes.push(
          `Sold-price lookup failed: ${err instanceof Error ? err.message : 'unknown error'}. ` +
            'Showing active listings only.',
        );
      }
    }

    const activePrices = rejectOutliers(active.map((c) => c.price));
    const soldPrices = rejectOutliers(sold.map((c) => c.price));

    if (active.length === 0 && sold.length === 0) {
      notes.push('No comparable listings found. Try a shorter, more generic search.');
    }

    const sellThrough =
      soldAvailable && sold.length + active.length > 0
        ? sold.length / (sold.length + active.length)
        : null;

    return {
      query,
      comps: [...sold, ...active],
      active: computeStats(activePrices),
      sold: computeStats(soldPrices),
      soldAvailable,
      sellThrough,
      notes,
    };
  }

  private async fetchActive(
    token: string,
    query: string,
    limit: number,
    condition?: string,
  ): Promise<CompRecord[]> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });

    const filters = ['buyingOptions:{FIXED_PRICE}'];
    const conditionIds = condition ? CONDITION_FILTER[condition] : undefined;
    if (conditionIds) filters.push(`conditionIds:{${conditionIds}}`);
    params.set('filter', filters.join(','));

    const res = await fetch(
      `${ebayApiBase()}/buy/browse/v1/item_summary/search?${params}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-EBAY-C-MARKETPLACE-ID': ebayMarketplaceId(),
        },
        // Comp data goes stale slowly; a short cache keeps repeat lookups fast.
        next: { revalidate: 900 },
      },
    );

    if (!res.ok) throw await toEbayError(res);

    const json = (await res.json()) as { itemSummaries?: BrowseItemSummary[] };
    return (json.itemSummaries ?? [])
      .map((it): CompRecord | null => {
        const price = Number(it.price?.value);
        if (!Number.isFinite(price) || price <= 0) return null;
        return {
          marketplace: 'EBAY',
          title: it.title ?? 'Untitled listing',
          price: round2(price),
          shipping: round2(Number(it.shippingOptions?.[0]?.shippingCost?.value) || 0),
          condition: it.condition ?? null,
          isSold: false,
          soldAt: null,
          url: it.itemWebUrl ?? null,
          imageUrl: it.image?.imageUrl ?? it.thumbnailImages?.[0]?.imageUrl ?? null,
        };
      })
      .filter((c): c is CompRecord => c !== null);
  }

  /**
   * Marketplace Insights — real sold prices for the last 90 days.
   * Throws 403 when the app doesn't have the limited-release scope.
   */
  private async fetchSold(
    token: string,
    query: string,
    limit: number,
    condition?: string,
  ): Promise<CompRecord[]> {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    const conditionIds = condition ? CONDITION_FILTER[condition] : undefined;
    if (conditionIds) params.set('filter', `conditionIds:{${conditionIds}}`);

    const res = await fetch(
      `${ebayApiBase()}/buy/marketplace_insights/v1_beta/item_sales/search?${params}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-EBAY-C-MARKETPLACE-ID': ebayMarketplaceId(),
        },
        next: { revalidate: 900 },
      },
    );

    if (!res.ok) throw await toEbayError(res);

    const json = (await res.json()) as { itemSales?: InsightsSalesItem[] };
    return (json.itemSales ?? [])
      .map((it): CompRecord | null => {
        const price = Number(it.lastSoldPrice?.value);
        if (!Number.isFinite(price) || price <= 0) return null;
        return {
          marketplace: 'EBAY',
          title: it.title ?? 'Untitled listing',
          price: round2(price),
          shipping: 0,
          condition: it.condition ?? null,
          isSold: true,
          soldAt: it.lastSoldDate ? new Date(it.lastSoldDate) : null,
          url: it.itemWebUrl ?? null,
          imageUrl: it.image?.imageUrl ?? null,
        };
      })
      .filter((c): c is CompRecord => c !== null);
  }
}
