import { getUserAccessToken } from '../ebay/auth';
import { ebayApiBase, ebayMarketplaceId, toEbayError } from '../ebay/config';
import { round2 } from '../money';
import type { ImportedLineItem, ImportedOrder } from './types';

/**
 * Pull past orders from eBay's Fulfillment API.
 *
 * This is the good path for eBay history: it returns the *actual*
 * `totalMarketplaceFee` eBay charged, not a rate estimate. eBay also revises
 * fees for days after a sale, which is exactly why the import is idempotent —
 * re-syncing a window overwrites the money and leaves everything else alone.
 *
 * Scope: `sell.fulfillment`, already requested when you connect your account.
 *
 * On history depth: eBay serves a bounded window through this endpoint and
 * the limit has moved over time, so this doesn't hard-code an assumption —
 * it asks for the range you pick and reports what came back. For anything
 * older than eBay will serve, use the CSV import with a Seller Hub export.
 */

interface EbayAmount {
  value?: string;
  currency?: string;
}

interface EbayLineItem {
  lineItemId?: string;
  legacyItemId?: string;
  sku?: string;
  title?: string;
  quantity?: number;
  lineItemCost?: EbayAmount;
  deliveryCost?: { shippingCost?: EbayAmount };
  ebayCollectAndRemitTaxes?: { amount?: EbayAmount }[];
  taxes?: { amount?: EbayAmount }[];
}

interface EbayOrder {
  orderId?: string;
  legacyOrderId?: string;
  creationDate?: string;
  orderPaymentStatus?: string;
  cancelStatus?: { cancelState?: string };
  buyer?: { username?: string };
  pricingSummary?: {
    priceSubtotal?: EbayAmount;
    deliveryCost?: EbayAmount;
    total?: EbayAmount;
    tax?: EbayAmount;
  };
  totalMarketplaceFee?: EbayAmount;
  lineItems?: EbayLineItem[];
  fulfillmentStartInstructions?: {
    shippingStep?: {
      shipTo?: {
        contactAddress?: {
          city?: string;
          stateOrProvince?: string;
          countryCode?: string;
        };
      };
    };
  }[];
}

function amount(a: EbayAmount | undefined): number {
  const n = Number(a?.value);
  return Number.isFinite(n) ? round2(n) : 0;
}

export interface EbaySyncOptions {
  since: Date;
  until?: Date;
  /** Safety valve so a first sync of a large account can't run unbounded. */
  maxOrders?: number;
}

export async function fetchEbayOrders(
  options: EbaySyncOptions,
): Promise<{ orders: ImportedOrder[]; truncated: boolean }> {
  const { since, until, maxOrders = 1000 } = options;

  const orders: ImportedOrder[] = [];
  let offset = 0;
  const limit = 200;
  let truncated = false;

  // eBay wants an ISO range in square brackets: [start..end] or [start..]
  const range = until
    ? `[${since.toISOString()}..${until.toISOString()}]`
    : `[${since.toISOString()}..]`;

  for (;;) {
    const params = new URLSearchParams({
      filter: `creationdate:${range}`,
      limit: String(limit),
      offset: String(offset),
    });

    const token = await getUserAccessToken();
    const res = await fetch(`${ebayApiBase()}/sell/fulfillment/v1/order?${params}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'X-EBAY-C-MARKETPLACE-ID': ebayMarketplaceId(),
      },
      cache: 'no-store',
    });

    if (!res.ok) throw await toEbayError(res);

    const json = (await res.json()) as { orders?: EbayOrder[]; total?: number };
    const page = json.orders ?? [];

    for (const order of page) {
      const mapped = mapOrder(order);
      if (mapped) orders.push(mapped);
    }

    offset += limit;
    if (page.length < limit) break;
    if (orders.length >= maxOrders) {
      truncated = true;
      break;
    }
  }

  return { orders, truncated };
}

function mapOrder(order: EbayOrder): ImportedOrder | null {
  const externalOrderId = order.orderId ?? order.legacyOrderId;
  if (!externalOrderId) return null;

  // Unpaid and cancelled orders aren't revenue.
  if (order.orderPaymentStatus && order.orderPaymentStatus !== 'PAID') return null;
  if (order.cancelStatus?.cancelState === 'CANCELED') return null;

  const soldAt = order.creationDate ? new Date(order.creationDate) : new Date();
  if (Number.isNaN(soldAt.getTime())) return null;

  const lineItems: ImportedLineItem[] = (order.lineItems ?? []).map((li) => ({
    sku: li.sku ?? null,
    title: li.title ?? 'Untitled eBay item',
    quantity: li.quantity && li.quantity > 0 ? li.quantity : 1,
    price: amount(li.lineItemCost),
    externalLineId: li.lineItemId ?? li.legacyItemId ?? null,
  }));

  if (lineItems.length === 0) return null;

  const address =
    order.fulfillmentStartInstructions?.[0]?.shippingStep?.shipTo?.contactAddress;
  const buyerLocation = [address?.city, address?.stateOrProvince, address?.countryCode]
    .filter(Boolean)
    .join(', ');

  return {
    marketplace: 'EBAY',
    externalOrderId,
    orderNumber: order.legacyOrderId ?? order.orderId ?? null,
    soldAt,
    lineItems,
    shippingCharged: amount(order.pricingSummary?.deliveryCost),
    // Sales tax eBay collects and remits was never the seller's money.
    taxCollected: amount(order.pricingSummary?.tax),
    // The real figure eBay charged — no estimate needed.
    marketplaceFees: order.totalMarketplaceFee
      ? amount(order.totalMarketplaceFee)
      : null,
    // eBay folds payment processing into the marketplace fee.
    paymentFees: order.totalMarketplaceFee ? 0 : null,
    // Postage isn't in the order payload; it comes from the shipping label,
    // which is a different API. Left null so the seller fills it in.
    shippingCost: null,
    // eBay's order feed carries no advertising or promotion spend.
    otherCosts: null,
    buyerName: order.buyer?.username ?? null,
    buyerLocation: buyerLocation || null,
    raw: order,
  };
}
