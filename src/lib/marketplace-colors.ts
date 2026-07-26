import type { Marketplace } from './enums';

/**
 * Marketplace → categorical slot, fixed once and never cycled.
 *
 * Color follows the entity, not its rank: filtering the dashboard to fewer
 * marketplaces must not repaint the survivors, so the mapping is by name.
 */
export const MARKETPLACE_SERIES_COLOR: Record<Marketplace, string> = {
  EBAY: 'var(--series-1)',
  MERCARI: 'var(--series-2)',
  FACEBOOK: 'var(--series-3)',
  POSHMARK: 'var(--series-4)',
  DEPOP: 'var(--series-5)',
};
