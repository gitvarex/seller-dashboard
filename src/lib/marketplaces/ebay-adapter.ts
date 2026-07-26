import { prisma } from '../db';
import { isEbayConfigured } from '../ebay/config';
import { endEbayListing, publishToEbay } from '../ebay/sell';
import { SETTING_KEYS, getSettings } from '../settings';
import type {
  ListingItemInput,
  MarketplaceAdapter,
  MarketplaceCapabilities,
  PublishResult,
} from './types';

export class EbayAdapter implements MarketplaceAdapter {
  readonly marketplace = 'EBAY' as const;
  readonly label = 'eBay';

  readonly capabilities: MarketplaceCapabilities = {
    titleLimit: 80,
    descriptionLimit: 500_000,
    maxPhotos: 24,
    kind: 'api',
    explanation:
      'Publishes a real listing through the eBay Sell API. The item goes live on your ' +
      'account immediately and you are responsible for fulfilling it.',
  };

  async isReady(): Promise<{ ready: boolean; reason?: string }> {
    if (!isEbayConfigured()) {
      return {
        ready: false,
        reason: 'Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to .env.',
      };
    }

    const conn = await prisma.marketplaceConnection.findUnique({
      where: { marketplace: 'EBAY' },
    });
    if (!conn || conn.status !== 'CONNECTED') {
      return { ready: false, reason: 'Connect your eBay account in Settings.' };
    }

    const settings = await getSettings();
    const missing = [
      !settings[SETTING_KEYS.ebayFulfillmentPolicyId] && 'shipping policy',
      !settings[SETTING_KEYS.ebayPaymentPolicyId] && 'payment policy',
      !settings[SETTING_KEYS.ebayReturnPolicyId] && 'return policy',
      !settings[SETTING_KEYS.ebayMerchantLocationKey] && 'inventory location',
    ].filter(Boolean) as string[];

    if (missing.length > 0) {
      return { ready: false, reason: `Choose your ${missing.join(', ')} in Settings.` };
    }

    return { ready: true };
  }

  validate(item: ListingItemInput): string[] {
    const errors: string[] = [];
    if (!item.title.trim()) errors.push('Title is required.');
    if (item.title.length > 80) errors.push('eBay titles are capped at 80 characters.');
    if (!item.description.trim()) errors.push('Description is required.');
    if (item.price <= 0) errors.push('Price must be greater than zero.');
    if (item.photoUrls.length === 0) errors.push('eBay requires at least one photo.');
    if (!item.sku.trim()) errors.push('SKU is required — eBay keys inventory by SKU.');
    return errors;
  }

  async publish(item: ListingItemInput): Promise<PublishResult> {
    const errors = this.validate(item);
    if (errors.length > 0) {
      return { ok: false, error: errors.join(' '), retryable: false };
    }

    try {
      const result = await publishToEbay(item);
      return {
        ok: true,
        externalId: result.offerId,
        externalUrl: result.listingUrl,
        message: result.listingId
          ? `Live on eBay as listing ${result.listingId}.`
          : 'Published to eBay.',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown eBay error.';
      return {
        ok: false,
        error: message,
        // Rate limits and 5xx are worth retrying; validation errors are not.
        retryable: /rate limit|timeout|temporarily|internal error|50\d/i.test(message),
      };
    }
  }

  async end(externalId: string): Promise<PublishResult> {
    try {
      await endEbayListing(externalId);
      return { ok: true, externalId, externalUrl: null, message: 'Listing withdrawn from eBay.' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unknown eBay error.',
        retryable: true,
      };
    }
  }
}
