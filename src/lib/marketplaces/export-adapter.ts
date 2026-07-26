import { CONDITION_LABELS, type Condition, type Marketplace } from '../enums';
import type {
  ListingItemInput,
  MarketplaceAdapter,
  MarketplaceCapabilities,
  PublishResult,
} from './types';

/**
 * Adapter for marketplaces with no public listing API.
 *
 * "Publishing" here means producing a finished, marketplace-shaped packet:
 * a title trimmed to their limit, a description written to their conventions,
 * their field names for the specifics, and the photo list in order. The seller
 * pastes it into the marketplace's own composer — usually under a minute.
 *
 * This is a deliberate stopping point, not an unfinished feature. Mercari and
 * Facebook Marketplace do not expose listing APIs to third parties, and
 * driving their web UIs with a headless browser breaks their terms of service
 * and reliably gets seller accounts banned. Generating the packet is the part
 * that can be automated safely; the paste is the part that can't.
 */

export interface ExportPacket extends Record<string, unknown> {
  marketplace: Marketplace;
  title: string;
  description: string;
  price: number;
  condition: string;
  category: string | null;
  brand: string | null;
  fields: Record<string, string>;
  photoUrls: string[];
  tags: string[];
  generatedAt: string;
}

interface ExportAdapterConfig {
  marketplace: Marketplace;
  label: string;
  capabilities: Omit<MarketplaceCapabilities, 'kind'>;
  /** Marketplace-specific condition vocabulary. */
  conditionMap: Record<Condition, string>;
  /** Rendered into the description tail, e.g. Mercari's hashtag convention. */
  decorate?: (item: ListingItemInput, body: string) => string;
  /** Extra marketplace-shaped fields alongside the generic ones. */
  extraFields?: (item: ListingItemInput) => Record<string, string>;
}

export class ExportAdapter implements MarketplaceAdapter {
  readonly marketplace: Marketplace;
  readonly label: string;
  readonly capabilities: MarketplaceCapabilities;

  private readonly config: ExportAdapterConfig;

  constructor(config: ExportAdapterConfig) {
    this.config = config;
    this.marketplace = config.marketplace;
    this.label = config.label;
    this.capabilities = { ...config.capabilities, kind: 'export' };
  }

  async isReady(): Promise<{ ready: boolean; reason?: string }> {
    // Nothing to authenticate — the packet is generated locally.
    return { ready: true };
  }

  validate(item: ListingItemInput): string[] {
    const errors: string[] = [];
    if (!item.title.trim()) errors.push('Title is required.');
    if (!item.description.trim()) errors.push('Description is required.');
    if (item.price <= 0) errors.push('Price must be greater than zero.');
    if (item.photoUrls.length === 0) {
      errors.push(`${this.label} requires at least one photo.`);
    }
    return errors;
  }

  async publish(item: ListingItemInput): Promise<PublishResult> {
    const errors = this.validate(item);
    if (errors.length > 0) {
      return { ok: false, error: errors.join(' '), retryable: false };
    }

    return {
      ok: true,
      externalId: null,
      externalUrl: null,
      payload: this.buildPacket(item),
      message:
        `Listing packet ready for ${this.label}. Copy it into their composer — ` +
        'this app cannot post it for you.',
    };
  }

  async end(): Promise<PublishResult> {
    return {
      ok: true,
      externalId: null,
      externalUrl: null,
      message: `Marked ended locally. End the listing on ${this.label} yourself.`,
    };
  }

  buildPacket(item: ListingItemInput): ExportPacket {
    const { titleLimit, descriptionLimit, maxPhotos } = this.capabilities;

    const title =
      item.title.length <= titleLimit ? item.title : trimToWord(item.title, titleLimit);

    let body = item.description.trim();
    if (item.conditionNotes?.trim()) {
      body += `\n\nCondition: ${item.conditionNotes.trim()}`;
    }
    if (this.config.decorate) {
      body = this.config.decorate(item, body);
    }

    const fields: Record<string, string> = {
      ...(item.brand ? { Brand: item.brand } : {}),
      ...item.itemSpecifics,
      ...(this.config.extraFields?.(item) ?? {}),
    };

    return {
      marketplace: this.marketplace,
      title,
      description: body.slice(0, descriptionLimit),
      price: item.price,
      condition:
        this.config.conditionMap[item.condition as Condition] ??
        CONDITION_LABELS[item.condition as Condition] ??
        item.condition,
      category: item.category,
      brand: item.brand,
      fields,
      photoUrls: item.photoUrls.slice(0, maxPhotos),
      tags: item.keywords.slice(0, 10),
      generatedAt: new Date().toISOString(),
    };
  }
}

function trimToWord(text: string, limit: number): string {
  const cut = text.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

/* -------------------------------------------------------------------------- */
/* Concrete export marketplaces                                                */
/* -------------------------------------------------------------------------- */

export const mercariAdapter = new ExportAdapter({
  marketplace: 'MERCARI',
  label: 'Mercari',
  capabilities: {
    titleLimit: 80,
    descriptionLimit: 1000,
    maxPhotos: 12,
    explanation:
      'Mercari has no public listing API. This generates a Mercari-shaped packet — ' +
      'title, 1000-character description, their condition wording, and hashtags — ' +
      'for you to paste into the Mercari app or website.',
  },
  conditionMap: {
    NEW: 'New',
    NEW_OTHER: 'Like new',
    NEW_WITH_DEFECTS: 'Like new',
    REFURBISHED: 'Good',
    USED_EXCELLENT: 'Like new',
    USED_GOOD: 'Good',
    USED_FAIR: 'Fair',
    FOR_PARTS: 'Poor',
  },
  // Mercari's search leans on hashtags in the description.
  decorate: (item, body) => {
    const tags = item.keywords
      .slice(0, 8)
      .map((k) => `#${k.replace(/[^a-zA-Z0-9]/g, '')}`)
      .filter((t) => t.length > 1);
    return tags.length > 0 ? `${body}\n\n${tags.join(' ')}` : body;
  },
});

export const facebookAdapter = new ExportAdapter({
  marketplace: 'FACEBOOK',
  label: 'Facebook Marketplace',
  capabilities: {
    titleLimit: 100,
    descriptionLimit: 5000,
    maxPhotos: 20,
    explanation:
      'Facebook Marketplace has no public listing API for individual sellers. This ' +
      'generates a packet matching their listing form so you can paste it in. ' +
      'Facebook buyers skew local, so the copy drops shipping-centric language.',
  },
  conditionMap: {
    NEW: 'New',
    NEW_OTHER: 'New',
    NEW_WITH_DEFECTS: 'Used - like new',
    REFURBISHED: 'Used - good',
    USED_EXCELLENT: 'Used - like new',
    USED_GOOD: 'Used - good',
    USED_FAIR: 'Used - fair',
    FOR_PARTS: 'Used - fair',
  },
  extraFields: (item) => ({
    ...(item.category ? { 'Facebook category': item.category } : {}),
    Availability: 'In stock',
  }),
});

export const poshmarkAdapter = new ExportAdapter({
  marketplace: 'POSHMARK',
  label: 'Poshmark',
  capabilities: {
    titleLimit: 80,
    descriptionLimit: 1500,
    maxPhotos: 16,
    explanation:
      'Poshmark has no public listing API. This generates a packet sized to their ' +
      'listing form for you to paste in.',
  },
  conditionMap: {
    NEW: 'NWT',
    NEW_OTHER: 'NWOT',
    NEW_WITH_DEFECTS: 'NWOT',
    REFURBISHED: 'Good used condition',
    USED_EXCELLENT: 'Excellent used condition',
    USED_GOOD: 'Good used condition',
    USED_FAIR: 'Fair condition',
    FOR_PARTS: 'Fair condition',
  },
});

export const depopAdapter = new ExportAdapter({
  marketplace: 'DEPOP',
  label: 'Depop',
  capabilities: {
    titleLimit: 65,
    descriptionLimit: 1000,
    maxPhotos: 8,
    explanation:
      'Depop has no public listing API. This generates a packet sized to their ' +
      'listing form for you to paste in.',
  },
  conditionMap: {
    NEW: 'Brand new',
    NEW_OTHER: 'Like new',
    NEW_WITH_DEFECTS: 'Like new',
    REFURBISHED: 'Used - fair',
    USED_EXCELLENT: 'Excellent',
    USED_GOOD: 'Good',
    USED_FAIR: 'Used - fair',
    FOR_PARTS: 'Used - fair',
  },
  decorate: (item, body) => {
    const tags = item.keywords
      .slice(0, 5)
      .map((k) => `#${k.replace(/[^a-zA-Z0-9]/g, '')}`)
      .filter((t) => t.length > 1);
    return tags.length > 0 ? `${body}\n\n${tags.join(' ')}` : body;
  },
});
