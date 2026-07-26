import type { Marketplace } from '../enums';

/**
 * The cross-listing adapter contract.
 *
 * Adapters come in two flavors, and the difference is not an implementation
 * gap — it is what each marketplace actually permits:
 *
 *  - `kind: 'api'`   — the marketplace has a public listing API we can call.
 *                      eBay is the only one of these today.
 *  - `kind: 'export'`— the marketplace has no public listing API. The adapter
 *                      produces a ready-to-paste packet (and CSV) so the last
 *                      step is a paste into their own composer.
 *
 * Mercari and Facebook Marketplace are 'export' deliberately. Neither offers a
 * public API for creating listings; automating their web UI with a headless
 * browser violates their terms of service and gets accounts banned, so this
 * app doesn't do it.
 */

export interface ListingItemInput {
  id: string;
  sku: string;
  title: string;
  description: string;
  brand: string | null;
  category: string | null;
  condition: string;
  conditionNotes: string | null;
  price: number;
  quantity: number;
  itemSpecifics: Record<string, string>;
  keywords: string[];
  photoUrls: string[];
  weightOz: number | null;
  lengthIn: number | null;
  widthIn: number | null;
  heightIn: number | null;
}

export interface PublishSuccess {
  ok: true;
  externalId: string | null;
  externalUrl: string | null;
  /** For export adapters: the packet the seller pastes. */
  payload?: Record<string, unknown>;
  message: string;
}

export interface PublishFailure {
  ok: false;
  error: string;
  /** True when retrying without changes could plausibly succeed. */
  retryable: boolean;
}

export type PublishResult = PublishSuccess | PublishFailure;

export interface MarketplaceCapabilities {
  titleLimit: number;
  descriptionLimit: number;
  maxPhotos: number;
  /** Whether publish() reaches a real API or produces an export packet. */
  kind: 'api' | 'export';
  /** Shown in the UI to explain what will happen when you click publish. */
  explanation: string;
}

export interface MarketplaceAdapter {
  readonly marketplace: Marketplace;
  readonly label: string;
  readonly capabilities: MarketplaceCapabilities;

  /** Whether the app has what it needs to publish (keys, OAuth, etc.). */
  isReady(): Promise<{ ready: boolean; reason?: string }>;

  /** Validate before publishing so errors surface in the UI, not mid-call. */
  validate(item: ListingItemInput): string[];

  publish(item: ListingItemInput): Promise<PublishResult>;

  /** End/withdraw a live listing. Export adapters just mark it ended locally. */
  end(externalId: string): Promise<PublishResult>;
}
