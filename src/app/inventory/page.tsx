import Link from 'next/link';
import Image from 'next/image';
import { ImageOff, Package, Plus, Search } from 'lucide-react';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { formatDateShort } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Table,
  Td,
  Th,
} from '@/components/ui';
import { ItemStatusBadge } from '@/components/status-badges';
import { MARKETPLACE_LABELS, type Marketplace } from '@/lib/enums';
import { MARKETPLACE_SERIES_COLOR } from '@/lib/marketplace-colors';
import { MISSING_COST_WHERE } from '@/lib/cogs';

export const dynamic = 'force-dynamic';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Listed' },
  { key: 'unlisted', label: 'Not listed' },
  { key: 'draft', label: 'Drafts' },
  { key: 'sold', label: 'Sold' },
  { key: 'imported', label: 'Needs cost' },
];

const SORTS = [
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest held' },
  { key: 'value', label: 'Highest price' },
];

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; sort?: string; q?: string }>;
}) {
  const params = await searchParams;
  const filter = params.filter ?? 'all';
  const sort = params.sort ?? 'newest';
  const query = params.q?.trim() ?? '';

  const where = {
    ...(query
      ? {
          OR: [
            { title: { contains: query } },
            { sku: { contains: query } },
            { brand: { contains: query } },
            { category: { contains: query } },
          ],
        }
      : {}),
    ...(filter === 'sold'
      ? { status: 'SOLD' }
      : filter === 'draft'
        ? { status: 'DRAFT' }
        : filter === 'active'
          ? { listings: { some: { status: 'ACTIVE' } } }
          : filter === 'unlisted'
            ? { listings: { none: {} }, status: { notIn: ['SOLD', 'ARCHIVED'] } }
            : // Placeholders conjured by an import that nobody has costed yet —
              // every one of them overstates profit until it's answered.
              filter === 'imported'
              ? MISSING_COST_WHERE
              : {}),
  };

  const items = await prisma.item.findMany({
    where,
    include: {
      photos: { orderBy: { position: 'asc' }, take: 1 },
      listings: { select: { marketplace: true, status: true } },
    },
    orderBy:
      sort === 'oldest'
        ? { purchaseDate: 'asc' }
        : sort === 'value'
          ? { listPrice: 'desc' }
          : { createdAt: 'desc' },
    take: 300,
  });

  const totalCost = items.reduce(
    (sum, i) => sum + i.costBasis * Math.max(0, i.quantity - i.quantitySold),
    0,
  );

  return (
    <div className="animate-in">
      <PageHeader
        title="Inventory"
        subtitle={`${items.length} ${items.length === 1 ? 'item' : 'items'} · ${formatMoney(
          totalCost,
        )} at cost in unsold stock`}
        action={
          <Link href="/inventory/new">
            <Button variant="primary">
              <Plus className="size-4" />
              New item
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form action="/inventory" className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            aria-hidden
          />
          <Input
            name="q"
            defaultValue={query}
            placeholder="Search title, SKU, brand…"
            className="w-56 pl-8"
            aria-label="Search inventory"
          />
          {filter !== 'all' ? <input type="hidden" name="filter" value={filter} /> : null}
          {sort !== 'newest' ? <input type="hidden" name="sort" value={sort} /> : null}
        </form>

        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
          {FILTERS.map((f) => {
            const qs = new URLSearchParams();
            if (f.key !== 'all') qs.set('filter', f.key);
            if (sort !== 'newest') qs.set('sort', sort);
            if (query) qs.set('q', query);
            return (
              <Link
                key={f.key}
                href={`/inventory${qs.toString() ? `?${qs}` : ''}`}
                className={
                  filter === f.key
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {f.label}
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
          {SORTS.map((s) => {
            const qs = new URLSearchParams();
            if (filter !== 'all') qs.set('filter', filter);
            if (s.key !== 'newest') qs.set('sort', s.key);
            if (query) qs.set('q', query);
            return (
              <Link
                key={s.key}
                href={`/inventory${qs.toString() ? `?${qs}` : ''}`}
                className={
                  sort === s.key
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {s.label}
              </Link>
            );
          })}
        </div>
      </div>

      <Card>
        {items.length === 0 ? (
          <EmptyState
            icon={<Package className="size-8" />}
            title={query ? `Nothing matches "${query}"` : 'No items yet'}
            description={
              query
                ? 'Try a shorter search, or clear the filters.'
                : 'Add your first item — photograph it, and the listing writes itself.'
            }
            action={
              query ? (
                <Link href="/inventory">
                  <Button>Clear filters</Button>
                </Link>
              ) : (
                <Link href="/inventory/new">
                  <Button variant="primary">
                    <Plus className="size-4" />
                    New item
                  </Button>
                </Link>
              )
            }
          />
        ) : (
          <Table className="min-w-[860px]">
            <thead>
              <tr>
                <Th className="w-14"> </Th>
                <Th>Item</Th>
                <Th>Status</Th>
                <Th>Listed on</Th>
                <Th className="text-right">Cost</Th>
                <Th className="text-right">List price</Th>
                <Th className="text-right">Bought</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const cover = item.photos[0];
                const live = item.listings.filter((l) =>
                  ['ACTIVE', 'SOLD'].includes(l.status),
                );
                const errored = item.listings.filter((l) => l.status === 'ERROR');

                return (
                  <tr key={item.id} className="transition-colors hover:bg-hover">
                    <Td className="pr-0">
                      <div className="relative size-10 overflow-hidden rounded-md border border-line bg-sunken">
                        {cover ? (
                          <Image
                            src={cover.url}
                            alt=""
                            fill
                            sizes="40px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="grid size-full place-items-center">
                            <ImageOff className="size-4 text-ink-muted" aria-hidden />
                          </div>
                        )}
                      </div>
                    </Td>
                    <Td className="max-w-[340px]">
                      <Link
                        href={`/inventory/${item.id}`}
                        className="block truncate text-sm font-medium hover:text-accent"
                        title={item.title}
                      >
                        {item.title}
                      </Link>
                      <span className="text-[11px] text-ink-muted">
                        {item.sku}
                        {item.brand ? ` · ${item.brand}` : ''}
                        {item.location ? ` · ${item.location}` : ''}
                      </span>
                    </Td>
                    <Td>
                      <div className="flex flex-col items-start gap-1">
                        <ItemStatusBadge status={item.status} />
                        {item.createdFromImport && item.costConfirmedAt === null ? (
                          <Badge tone="warning" title="Profit is overstated until you set a cost">
                            no cost
                          </Badge>
                        ) : null}
                      </div>
                    </Td>
                    <Td>
                      {live.length === 0 && errored.length === 0 ? (
                        <span className="text-xs text-ink-muted">—</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {live.map((l) => (
                            <span
                              key={l.marketplace}
                              title={MARKETPLACE_LABELS[l.marketplace as Marketplace]}
                              className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-secondary"
                            >
                              <span
                                aria-hidden
                                className="size-1.5 rounded-full"
                                style={{
                                  background:
                                    MARKETPLACE_SERIES_COLOR[l.marketplace as Marketplace],
                                }}
                              />
                              {MARKETPLACE_LABELS[l.marketplace as Marketplace] ??
                                l.marketplace}
                            </span>
                          ))}
                          {errored.length > 0 ? (
                            <Badge tone="critical">{errored.length} failed</Badge>
                          ) : null}
                        </div>
                      )}
                    </Td>
                    <Td className="text-right text-sm tnum">{formatMoney(item.costBasis)}</Td>
                    <Td className="text-right text-sm tnum">
                      {item.listPrice ? formatMoney(item.listPrice) : '—'}
                    </Td>
                    <Td className="whitespace-nowrap text-right text-sm text-ink-secondary">
                      {formatDateShort(item.purchaseDate)}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
