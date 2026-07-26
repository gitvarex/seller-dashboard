import { Badge } from '@/components/ui';
import { MARKETPLACE_SERIES_COLOR } from '@/lib/marketplace-colors';
import {
  ITEM_STATUS_LABELS,
  LISTING_STATUS_LABELS,
  MARKETPLACE_LABELS,
  type ItemStatus,
  type ListingStatus,
  type Marketplace,
} from '@/lib/enums';

const ITEM_TONE: Record<ItemStatus, 'neutral' | 'accent' | 'good' | 'muted'> = {
  DRAFT: 'muted',
  READY: 'neutral',
  ACTIVE: 'accent',
  SOLD: 'good',
  ARCHIVED: 'muted',
};

export function ItemStatusBadge({ status }: { status: string }) {
  const key = status as ItemStatus;
  return (
    <Badge tone={ITEM_TONE[key] ?? 'neutral'}>{ITEM_STATUS_LABELS[key] ?? status}</Badge>
  );
}

const LISTING_TONE: Record<
  ListingStatus,
  'neutral' | 'accent' | 'good' | 'warning' | 'critical' | 'muted'
> = {
  DRAFT: 'muted',
  QUEUED: 'neutral',
  PUBLISHING: 'warning',
  ACTIVE: 'accent',
  SOLD: 'good',
  ENDED: 'muted',
  ERROR: 'critical',
};

export function ListingStatusBadge({ status }: { status: string }) {
  const key = status as ListingStatus;
  return (
    <Badge tone={LISTING_TONE[key] ?? 'neutral'}>{LISTING_STATUS_LABELS[key] ?? status}</Badge>
  );
}

/** Marketplace name with its fixed series color as the identity mark. */
export function MarketplaceTag({ marketplace }: { marketplace: string }) {
  const key = marketplace as Marketplace;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-ink">
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ background: MARKETPLACE_SERIES_COLOR[key] ?? 'var(--ink-muted)' }}
      />
      {MARKETPLACE_LABELS[key] ?? marketplace}
    </span>
  );
}
