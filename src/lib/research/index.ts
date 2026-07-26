import { prisma } from '../db';
import { EbayResearchProvider, computeStats } from './ebay';
import type { CompRecord, ResearchProvider, ResearchResult } from './types';

export * from './types';
export { computeStats } from './ebay';

const providers: ResearchProvider[] = [new EbayResearchProvider()];

export function researchProviders(): ResearchProvider[] {
  return providers;
}

export function getResearchProvider(id = 'ebay'): ResearchProvider {
  const p = providers.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown research provider: ${id}`);
  return p;
}

/**
 * Run research for an item, persist the comps, and roll the summary onto the
 * item so inventory views can show a price signal without re-querying.
 *
 * Only *sold* prices update the item's median when sold data is available —
 * otherwise we fall back to active asking prices and the UI labels the number
 * as an asking-price estimate.
 */
export async function researchItem(
  itemId: string,
  query: string,
  options: { condition?: string; providerId?: string } = {},
): Promise<ResearchResult> {
  const provider = getResearchProvider(options.providerId);
  const result = await provider.research(query, { condition: options.condition });

  const basis = result.soldAvailable && result.sold.count > 0 ? result.sold : result.active;

  await prisma.$transaction([
    // Replace this provider's previous comps rather than accumulating them.
    prisma.comp.deleteMany({
      where: { itemId, marketplace: 'EBAY' },
    }),
    prisma.comp.createMany({
      data: result.comps.map((c) => ({
        itemId,
        marketplace: c.marketplace,
        title: c.title,
        price: c.price,
        shipping: c.shipping,
        condition: c.condition,
        isSold: c.isSold,
        soldAt: c.soldAt,
        url: c.url,
        imageUrl: c.imageUrl,
        query,
      })),
    }),
    prisma.item.update({
      where: { id: itemId },
      data: {
        compsQuery: query,
        compsMedianPrice: basis.median,
        compsLowPrice: basis.p25 ?? basis.low,
        compsHighPrice: basis.p75 ?? basis.high,
        compsSoldCount: result.sold.count,
        compsActiveCount: result.active.count,
        compsSellThrough: result.sellThrough,
        compsUpdatedAt: new Date(),
      },
    }),
  ]);

  return result;
}

/**
 * Recompute an item's summary from whatever comps are stored — including ones
 * the seller typed in by hand. Called after a manual comp is added or removed.
 */
export async function recomputeItemComps(itemId: string): Promise<void> {
  const comps = await prisma.comp.findMany({ where: { itemId } });

  const sold = comps.filter((c) => c.isSold);
  const active = comps.filter((c) => !c.isSold);
  const soldStats = computeStats(sold.map((c) => c.price));
  const activeStats = computeStats(active.map((c) => c.price));
  const basis = soldStats.count > 0 ? soldStats : activeStats;

  await prisma.item.update({
    where: { id: itemId },
    data: {
      compsMedianPrice: basis.median,
      compsLowPrice: basis.p25 ?? basis.low,
      compsHighPrice: basis.p75 ?? basis.high,
      compsSoldCount: soldStats.count,
      compsActiveCount: activeStats.count,
      compsSellThrough:
        comps.length > 0 ? soldStats.count / comps.length : null,
      compsUpdatedAt: new Date(),
    },
  });
}

export type { CompRecord };
