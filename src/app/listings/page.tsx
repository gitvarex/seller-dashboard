import Link from 'next/link';
import { ExternalLink, Tag, TriangleAlert } from 'lucide-react';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { relativeTime } from '@/lib/utils';
import { Card, EmptyState, PageHeader, Table, Td, Th } from '@/components/ui';
import { StatTile } from '@/components/stat-tile';
import { ListingStatusBadge, MarketplaceTag } from '@/components/status-badges';
import {
  LISTING_STATUS_LABELS,
  MARKETPLACE_LABELS,
  type ListingStatus,
  type Marketplace,
} from '@/lib/enums';

export const dynamic = 'force-dynamic';

export default async function ListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ marketplace?: string; status?: string }>;
}) {
  const params = await searchParams;

  const listings = await prisma.listing.findMany({
    where: {
      ...(params.marketplace ? { marketplace: params.marketplace } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
    include: {
      item: {
        select: { id: true, title: true, sku: true, costBasis: true },
      },
    },
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    take: 500,
  });

  const all = await prisma.listing.findMany({
    select: { marketplace: true, status: true, price: true },
  });

  const live = all.filter((l) => l.status === 'ACTIVE');
  const errored = all.filter((l) => l.status === 'ERROR');
  const drafts = all.filter((l) => l.status === 'DRAFT');
  const liveValue = live.reduce((sum, l) => sum + l.price, 0);

  const marketplaces = [...new Set(all.map((l) => l.marketplace))];
  const statuses = [...new Set(all.map((l) => l.status))];

  return (
    <div className="animate-in">
      <PageHeader
        title="Listings"
        subtitle="Every listing across every marketplace, in one place."
      />

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Live listings" value={String(live.length)} />
        <StatTile label="Live at list price" value={formatMoney(liveValue)} />
        <StatTile
          label="Ready to paste"
          value={String(drafts.length)}
          hint="Packets waiting for you to post"
        />
        <StatTile
          label="Failed"
          value={String(errored.length)}
          upIsGood={false}
          hint={errored.length > 0 ? 'Check the error on each one' : 'Nothing failing'}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
          <FilterLink
            href="/listings"
            active={!params.marketplace && !params.status}
            label="All"
          />
          {marketplaces.map((m) => (
            <FilterLink
              key={m}
              href={`/listings?marketplace=${m}${params.status ? `&status=${params.status}` : ''}`}
              active={params.marketplace === m}
              label={MARKETPLACE_LABELS[m as Marketplace] ?? m}
            />
          ))}
        </div>

        {statuses.length > 1 ? (
          <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
            {statuses.map((s) => (
              <FilterLink
                key={s}
                href={`/listings?status=${s}${
                  params.marketplace ? `&marketplace=${params.marketplace}` : ''
                }`}
                active={params.status === s}
                label={LISTING_STATUS_LABELS[s as ListingStatus] ?? s}
              />
            ))}
          </div>
        ) : null}
      </div>

      <Card>
        {listings.length === 0 ? (
          <EmptyState
            icon={<Tag className="size-8" />}
            title="No listings yet"
            description="Open an item and cross-list it to get started."
          />
        ) : (
          <Table className="min-w-[820px]">
            <thead>
              <tr>
                <Th>Item</Th>
                <Th>Marketplace</Th>
                <Th>Status</Th>
                <Th className="text-right">Price</Th>
                <Th>Updated</Th>
                <Th> </Th>
              </tr>
            </thead>
            <tbody>
              {listings.map((listing) => (
                <tr key={listing.id} className="transition-colors hover:bg-hover">
                  <Td className="max-w-[320px]">
                    <Link
                      href={`/inventory/${listing.item.id}`}
                      className="block truncate text-sm hover:text-accent"
                      title={listing.item.title}
                    >
                      {listing.item.title}
                    </Link>
                    <span className="text-[11px] text-ink-muted">{listing.item.sku}</span>
                  </Td>
                  <Td>
                    <MarketplaceTag marketplace={listing.marketplace} />
                  </Td>
                  <Td>
                    <ListingStatusBadge status={listing.status} />
                    {listing.lastError ? (
                      <span
                        className="mt-1 flex items-start gap-1 text-[11px] text-critical-text"
                        title={listing.lastError}
                      >
                        <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden />
                        <span className="line-clamp-2">{listing.lastError}</span>
                      </span>
                    ) : null}
                  </Td>
                  <Td className="text-right text-sm tnum">{formatMoney(listing.price)}</Td>
                  <Td className="whitespace-nowrap text-sm text-ink-secondary">
                    {relativeTime(listing.updatedAt)}
                  </Td>
                  <Td className="text-right">
                    {listing.externalUrl ? (
                      <a
                        href={listing.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open listing"
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                      >
                        Open
                        <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <Link
                        href={`/inventory/${listing.item.id}`}
                        className="text-xs text-ink-muted hover:text-ink hover:underline"
                      >
                        Details
                      </Link>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function FilterLink({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={
        active
          ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
          : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
      }
    >
      {label}
    </Link>
  );
}
