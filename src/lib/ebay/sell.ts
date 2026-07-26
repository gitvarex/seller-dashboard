import { getUserAccessToken } from './auth';
import { ebayApiBase, ebayMarketplaceId, toEbayError } from './config';
import { SETTING_KEYS, getSettings } from '../settings';
import type { ListingItemInput } from '../marketplaces/types';

/**
 * eBay Sell API — the real cross-listing path.
 *
 * Publishing is a three-step dance:
 *   1. PUT an inventory item keyed by your SKU (what the thing is)
 *   2. POST an offer against that SKU (price, category, business policies)
 *   3. POST publish on the offer (it goes live)
 *
 * Step 2 needs three business policy IDs and a merchant location. Those are
 * set up once in your eBay account and selected in this app's Settings page;
 * eBay rejects the offer without them.
 */

const CONDITION_MAP: Record<string, string> = {
  NEW: 'NEW',
  NEW_OTHER: 'NEW_OTHER',
  NEW_WITH_DEFECTS: 'NEW_WITH_DEFECTS',
  REFURBISHED: 'SELLER_REFURBISHED',
  USED_EXCELLENT: 'USED_EXCELLENT',
  USED_GOOD: 'USED_GOOD',
  USED_FAIR: 'USED_ACCEPTABLE',
  FOR_PARTS: 'FOR_PARTS_OR_NOT_WORKING',
};

async function ebayFetch(
  path: string,
  init: RequestInit & { contentLanguage?: boolean } = {},
): Promise<Response> {
  const token = await getUserAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-EBAY-C-MARKETPLACE-ID': ebayMarketplaceId(),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.contentLanguage !== false) {
    headers['Content-Language'] = 'en-US';
  }

  return fetch(`${ebayApiBase()}${path}`, { ...init, headers, cache: 'no-store' });
}

/* -------------------------------------------------------------------------- */
/* Account setup helpers — used by the Settings page                           */
/* -------------------------------------------------------------------------- */

export interface EbayPolicy {
  id: string;
  name: string;
  description?: string;
}

async function listPolicies(
  kind: 'fulfillment_policy' | 'payment_policy' | 'return_policy',
): Promise<EbayPolicy[]> {
  const res = await ebayFetch(
    `/sell/account/v1/${kind}?marketplace_id=${ebayMarketplaceId()}`,
    { method: 'GET' },
  );
  if (!res.ok) throw await toEbayError(res);

  const json = (await res.json()) as Record<string, unknown>;
  const listKey = `${kind.replace('_policy', 'Policies')}` as const;
  const rows = (json[listKey] ?? json.fulfillmentPolicies ?? json.paymentPolicies ?? json.returnPolicies ?? []) as {
    fulfillmentPolicyId?: string;
    paymentPolicyId?: string;
    returnPolicyId?: string;
    name?: string;
    description?: string;
  }[];

  return rows.map((r) => ({
    id: r.fulfillmentPolicyId ?? r.paymentPolicyId ?? r.returnPolicyId ?? '',
    name: r.name ?? 'Unnamed policy',
    description: r.description,
  }));
}

export async function getEbayAccountSetup(): Promise<{
  fulfillment: EbayPolicy[];
  payment: EbayPolicy[];
  return: EbayPolicy[];
  locations: { key: string; name: string }[];
}> {
  const [fulfillment, payment, ret, locationsRes] = await Promise.all([
    listPolicies('fulfillment_policy'),
    listPolicies('payment_policy'),
    listPolicies('return_policy'),
    ebayFetch('/sell/inventory/v1/location?limit=50', { method: 'GET' }),
  ]);

  let locations: { key: string; name: string }[] = [];
  if (locationsRes.ok) {
    const json = (await locationsRes.json()) as {
      locations?: { merchantLocationKey?: string; name?: string }[];
    };
    locations = (json.locations ?? []).map((l) => ({
      key: l.merchantLocationKey ?? '',
      name: l.name || l.merchantLocationKey || 'Unnamed location',
    }));
  }

  return { fulfillment, payment, return: ret, locations };
}

/** Ask eBay's taxonomy service which category a title belongs in. */
export async function suggestCategoryId(title: string): Promise<string | null> {
  const treeRes = await ebayFetch(
    `/commerce/taxonomy/v1/get_default_category_tree_id?marketplace_id=${ebayMarketplaceId()}`,
    { method: 'GET' },
  );
  if (!treeRes.ok) return null;

  const { categoryTreeId } = (await treeRes.json()) as { categoryTreeId?: string };
  if (!categoryTreeId) return null;

  const res = await ebayFetch(
    `/commerce/taxonomy/v1/category_tree/${categoryTreeId}/get_category_suggestions?q=${encodeURIComponent(
      title,
    )}`,
    { method: 'GET' },
  );
  if (!res.ok) return null;

  const json = (await res.json()) as {
    categorySuggestions?: { category?: { categoryId?: string } }[];
  };
  return json.categorySuggestions?.[0]?.category?.categoryId ?? null;
}

/* -------------------------------------------------------------------------- */
/* Publishing                                                                  */
/* -------------------------------------------------------------------------- */

export interface EbayPublishResult {
  offerId: string;
  listingId: string | null;
  listingUrl: string | null;
}

export async function publishToEbay(item: ListingItemInput): Promise<EbayPublishResult> {
  const settings = await getSettings();

  const fulfillmentPolicyId = settings[SETTING_KEYS.ebayFulfillmentPolicyId];
  const paymentPolicyId = settings[SETTING_KEYS.ebayPaymentPolicyId];
  const returnPolicyId = settings[SETTING_KEYS.ebayReturnPolicyId];
  const merchantLocationKey = settings[SETTING_KEYS.ebayMerchantLocationKey];

  const missing = [
    !fulfillmentPolicyId && 'shipping policy',
    !paymentPolicyId && 'payment policy',
    !returnPolicyId && 'return policy',
    !merchantLocationKey && 'inventory location',
  ].filter(Boolean);

  if (missing.length > 0) {
    throw new Error(
      `eBay needs your ${missing.join(', ')} before it will accept a listing. ` +
        'Pick them on the Settings page.',
    );
  }

  // 1. Inventory item — keyed by SKU, so re-publishing updates in place.
  const inventoryRes = await ebayFetch(
    `/sell/inventory/v1/inventory_item/${encodeURIComponent(item.sku)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        availability: {
          shipToLocationAvailability: { quantity: Math.max(1, item.quantity) },
        },
        condition: CONDITION_MAP[item.condition] ?? 'USED_GOOD',
        ...(item.conditionNotes
          ? { conditionDescription: item.conditionNotes.slice(0, 1000) }
          : {}),
        product: {
          title: item.title.slice(0, 80),
          description: item.description.slice(0, 500000),
          ...(item.brand ? { brand: item.brand } : {}),
          aspects: toAspects(item),
          imageUrls: item.photoUrls.slice(0, 24),
        },
        ...(item.weightOz
          ? {
              packageWeightAndSize: {
                weight: { value: item.weightOz, unit: 'OUNCE' },
                ...(item.lengthIn && item.widthIn && item.heightIn
                  ? {
                      dimensions: {
                        length: item.lengthIn,
                        width: item.widthIn,
                        height: item.heightIn,
                        unit: 'INCH',
                      },
                    }
                  : {}),
              },
            }
          : {}),
      }),
    },
  );

  if (!inventoryRes.ok) throw await toEbayError(inventoryRes);

  // 2. Offer. An offer already exists if this SKU was published before.
  const categoryId = await suggestCategoryId(item.title);
  const offerBody = {
    sku: item.sku,
    marketplaceId: ebayMarketplaceId(),
    format: 'FIXED_PRICE',
    availableQuantity: Math.max(1, item.quantity),
    ...(categoryId ? { categoryId } : {}),
    listingDescription: item.description.slice(0, 500000),
    listingPolicies: {
      fulfillmentPolicyId,
      paymentPolicyId,
      returnPolicyId,
    },
    pricingSummary: {
      price: { value: item.price.toFixed(2), currency: 'USD' },
    },
    merchantLocationKey,
  };

  let offerId = await findExistingOfferId(item.sku);

  if (offerId) {
    const updateRes = await ebayFetch(`/sell/inventory/v1/offer/${offerId}`, {
      method: 'PUT',
      body: JSON.stringify(offerBody),
    });
    if (!updateRes.ok) throw await toEbayError(updateRes);
  } else {
    const createRes = await ebayFetch('/sell/inventory/v1/offer', {
      method: 'POST',
      body: JSON.stringify(offerBody),
    });
    if (!createRes.ok) throw await toEbayError(createRes);
    const created = (await createRes.json()) as { offerId?: string };
    offerId = created.offerId ?? null;
  }

  if (!offerId) throw new Error('eBay accepted the offer but returned no offer ID.');

  // 3. Publish.
  const publishRes = await ebayFetch(`/sell/inventory/v1/offer/${offerId}/publish`, {
    method: 'POST',
  });
  if (!publishRes.ok) throw await toEbayError(publishRes);

  const published = (await publishRes.json()) as { listingId?: string };
  const listingId = published.listingId ?? null;

  return {
    offerId,
    listingId,
    listingUrl: listingId
      ? `https://www.${ebayApiBase().includes('sandbox') ? 'sandbox.' : ''}ebay.com/itm/${listingId}`
      : null,
  };
}

async function findExistingOfferId(sku: string): Promise<string | null> {
  const res = await ebayFetch(
    `/sell/inventory/v1/offer?sku=${encodeURIComponent(sku)}&marketplace_id=${ebayMarketplaceId()}`,
    { method: 'GET' },
  );
  if (!res.ok) return null;

  const json = (await res.json()) as { offers?: { offerId?: string; status?: string }[] };
  return json.offers?.[0]?.offerId ?? null;
}

export async function endEbayListing(offerId: string): Promise<void> {
  const res = await ebayFetch(`/sell/inventory/v1/offer/${offerId}/withdraw`, {
    method: 'POST',
  });
  // 404 means it's already gone — that's the desired end state, not a failure.
  if (!res.ok && res.status !== 404) throw await toEbayError(res);
}

/** eBay wants aspects as name -> array of values. */
function toAspects(item: ListingItemInput): Record<string, string[]> {
  const aspects: Record<string, string[]> = {};
  for (const [name, value] of Object.entries(item.itemSpecifics)) {
    if (name && value) aspects[name] = [String(value)];
  }
  if (item.brand && !aspects.Brand) aspects.Brand = [item.brand];
  return aspects;
}
