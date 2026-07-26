import { prisma } from '../db';
import type { Marketplace } from '../enums';
import { asStringArray, asStringRecord } from '../utils';
import { EbayAdapter } from './ebay-adapter';
import {
  depopAdapter,
  facebookAdapter,
  mercariAdapter,
  poshmarkAdapter,
} from './export-adapter';
import type { ListingItemInput, MarketplaceAdapter, PublishResult } from './types';

export * from './types';
export { ExportAdapter, type ExportPacket } from './export-adapter';

const ADAPTERS: Record<Marketplace, MarketplaceAdapter> = {
  EBAY: new EbayAdapter(),
  MERCARI: mercariAdapter,
  FACEBOOK: facebookAdapter,
  POSHMARK: poshmarkAdapter,
  DEPOP: depopAdapter,
};

export function getAdapter(marketplace: Marketplace): MarketplaceAdapter {
  const adapter = ADAPTERS[marketplace];
  if (!adapter) throw new Error(`No adapter registered for ${marketplace}`);
  return adapter;
}

export function allAdapters(): MarketplaceAdapter[] {
  return Object.values(ADAPTERS);
}

/** Readiness for every marketplace — drives the Settings and cross-list UIs. */
export async function adapterReadiness(): Promise<
  { marketplace: Marketplace; label: string; kind: 'api' | 'export'; ready: boolean; reason?: string; explanation: string }[]
> {
  return Promise.all(
    allAdapters().map(async (a) => {
      const { ready, reason } = await a.isReady();
      return {
        marketplace: a.marketplace,
        label: a.label,
        kind: a.capabilities.kind,
        ready,
        reason,
        explanation: a.capabilities.explanation,
      };
    }),
  );
}

/** Build the adapter input from a stored item, with an optional price override. */
export async function toListingInput(
  itemId: string,
  overrides: { price?: number; quantity?: number } = {},
): Promise<ListingItemInput> {
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    include: { photos: { orderBy: { position: 'asc' } } },
  });

  if (!item) throw new Error(`Item ${itemId} not found.`);

  const origin = process.env.APP_URL || 'http://localhost:3000';

  return {
    id: item.id,
    sku: item.sku,
    title: item.title,
    description: item.description,
    brand: item.brand,
    category: item.category,
    condition: item.condition,
    conditionNotes: item.conditionNotes,
    price: overrides.price ?? item.listPrice ?? 0,
    quantity: overrides.quantity ?? Math.max(1, item.quantity - item.quantitySold),
    itemSpecifics: asStringRecord(item.itemSpecifics),
    keywords: asStringArray(item.keywords),
    // Marketplaces fetch photos over HTTP, so they must be absolute URLs.
    photoUrls: item.photos.map((p) =>
      p.url.startsWith('http') ? p.url : `${origin}${p.url}`,
    ),
    weightOz: item.weightOz,
    lengthIn: item.lengthIn,
    widthIn: item.widthIn,
    heightIn: item.heightIn,
  };
}

export interface CrossListOutcome {
  marketplace: Marketplace;
  label: string;
  kind: 'api' | 'export';
  result: PublishResult;
}

/**
 * Publish one item to several marketplaces.
 *
 * Each marketplace is independent: one failure never blocks the others, and
 * every outcome is written to its Listing row so the UI can show exactly what
 * happened where.
 */
export async function crossList(
  itemId: string,
  marketplaces: Marketplace[],
  overrides: { price?: number; quantity?: number } = {},
): Promise<CrossListOutcome[]> {
  const input = await toListingInput(itemId, overrides);

  const outcomes = await Promise.all(
    marketplaces.map(async (marketplace): Promise<CrossListOutcome> => {
      const adapter = getAdapter(marketplace);

      await prisma.listing.upsert({
        where: { itemId_marketplace: { itemId, marketplace } },
        create: {
          itemId,
          marketplace,
          status: 'PUBLISHING',
          price: input.price,
          quantity: input.quantity,
        },
        update: { status: 'PUBLISHING', price: input.price, lastError: null },
      });

      const readiness = await adapter.isReady();
      const result: PublishResult = readiness.ready
        ? await adapter.publish(input)
        : {
            ok: false,
            error: readiness.reason ?? `${adapter.label} is not configured.`,
            retryable: false,
          };

      await prisma.listing.update({
        where: { itemId_marketplace: { itemId, marketplace } },
        data: result.ok
          ? {
              // An export packet isn't live anywhere yet — it's a ready draft
              // waiting on a paste, so don't claim ACTIVE for it.
              status: adapter.capabilities.kind === 'api' ? 'ACTIVE' : 'DRAFT',
              externalId: result.externalId,
              externalUrl: result.externalUrl,
              payload: (result.payload ?? null) as never,
              publishedAt: adapter.capabilities.kind === 'api' ? new Date() : null,
              lastSyncedAt: new Date(),
              lastError: null,
            }
          : { status: 'ERROR', lastError: result.error },
      });

      return { marketplace, label: adapter.label, kind: adapter.capabilities.kind, result };
    }),
  );

  // An item with at least one live listing is ACTIVE.
  const anyLive = outcomes.some((o) => o.kind === 'api' && o.result.ok);
  if (anyLive) {
    await prisma.item.update({
      where: { id: itemId },
      data: { status: 'ACTIVE' },
    });
  }

  return outcomes;
}

/** CSV of export packets — one row per listing, for bulk-upload tools. */
export function packetsToCsv(packets: Record<string, unknown>[]): string {
  if (packets.length === 0) return '';

  const columns = [
    'marketplace',
    'title',
    'price',
    'condition',
    'category',
    'brand',
    'description',
    'tags',
    'photoUrls',
  ];

  const escape = (v: unknown): string => {
    if (v == null) return '';
    const s = Array.isArray(v) ? v.join(' | ') : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  return [
    columns.join(','),
    ...packets.map((p) => columns.map((c) => escape(p[c])).join(',')),
  ].join('\n');
}
