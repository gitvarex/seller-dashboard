import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink, ImageOff, Info, Package, TriangleAlert } from 'lucide-react';
import { prisma } from '@/lib/db';
import { adapterReadiness } from '@/lib/marketplaces';
import {
  computeSaleMoney,
  formatMoney,
  formatPercent,
  projectProfit,
} from '@/lib/money';
import { asStringArray, asStringRecord, formatDate, relativeTime } from '@/lib/utils';
import {
  Badge,
  Callout,
  Card,
  CardHeader,
  PageHeader,
  Table,
  Td,
  Th,
} from '@/components/ui';
import {
  ItemStatusBadge,
  ListingStatusBadge,
  MarketplaceTag,
} from '@/components/status-badges';
import { CONDITION_LABELS, type Condition, type Marketplace } from '@/lib/enums';
import { CrossListPanel, ExportPacketView } from './cross-list-panel';
import { RecordSaleForm } from './record-sale-form';
import { SaleAttachments } from './sale-attachments';
import { AttachmentsPanel } from '@/components/attachments-panel';
import { MARKETPLACE_LABELS } from '@/lib/enums';

export const dynamic = 'force-dynamic';

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [item, adapters] = await Promise.all([
    prisma.item.findUnique({
      where: { id },
      include: {
        photos: { orderBy: { position: 'asc' } },
        listings: { orderBy: { marketplace: 'asc' } },
        sales: {
          orderBy: { soldAt: 'desc' },
          include: { attachments: { orderBy: { createdAt: 'desc' } } },
        },
        attachments: { orderBy: { createdAt: 'desc' } },
        comps: { orderBy: [{ isSold: 'desc' }, { price: 'asc' }] },
      },
    }),
    adapterReadiness(),
  ]);

  if (!item) notFound();

  const keywords = asStringArray(item.keywords);
  const specifics = asStringRecord(item.itemSpecifics);
  const remaining = Math.max(0, item.quantity - item.quantitySold);
  const cover = item.photos[0];

  const existingListings = Object.fromEntries(
    item.listings.map((l) => [l.marketplace, l.status]),
  );

  const projection =
    item.listPrice && item.listPrice > 0
      ? projectProfit('EBAY', item.listPrice, item.costBasis)
      : null;

  const realized = item.sales.map(computeSaleMoney);
  const realizedProfit = realized.reduce((a, m) => a + m.profit, 0);

  const soldComps = item.comps.filter((c) => c.isSold);
  const activeComps = item.comps.filter((c) => !c.isSold);

  return (
    <div className="animate-in">
      <div className="mb-4">
        <Link
          href="/inventory"
          className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
        >
          ← Inventory
        </Link>
      </div>

      <PageHeader
        title={item.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <ItemStatusBadge status={item.status} />
            <span className="text-xs text-ink-muted">
              {item.sku}
              {item.brand ? ` · ${item.brand}` : ''}
              {item.category ? ` · ${item.category}` : ''}
              {item.location ? ` · ${item.location}` : ''}
            </span>
          </span>
        }
        action={
          <RecordSaleForm
            itemId={item.id}
            costBasis={item.costBasis}
            defaultPrice={item.listPrice ?? 0}
            remaining={remaining}
            listedOn={item.listings.map((l) => l.marketplace as Marketplace)}
          />
        }
      />

      {item.createdFromImport && item.costConfirmedAt === null ? (
        <div className="mb-3">
          <Callout
            tone="warning"
            icon={<TriangleAlert className="size-4" />}
            title="This item came from an imported sale and has no cost basis"
          >
            Its profit below reads as pure revenue because nothing records what you paid
            for it.{' '}
            <Link href="/sales/costs" className="text-accent hover:underline">
              Fill in the missing costs
            </Link>{' '}
            to make the number real.
          </Callout>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* ---------------------------- Left column --------------------------- */}
        <div className="space-y-3 lg:col-span-2">
          <Card>
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-[200px_1fr]">
              <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-sunken">
                {cover ? (
                  <Image
                    src={cover.url}
                    alt={item.title}
                    fill
                    sizes="200px"
                    className="object-cover"
                  />
                ) : (
                  <div className="grid size-full place-items-center">
                    <ImageOff className="size-6 text-ink-muted" aria-hidden />
                  </div>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 self-start text-sm">
                <div>
                  <dt className="text-xs text-ink-muted">Condition</dt>
                  <dd>{CONDITION_LABELS[item.condition as Condition] ?? item.condition}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">In stock</dt>
                  <dd className="tnum">
                    {remaining} of {item.quantity}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Cost</dt>
                  <dd className="tnum">{formatMoney(item.costBasis)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">List price</dt>
                  <dd className="tnum">
                    {item.listPrice ? formatMoney(item.listPrice) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Bought</dt>
                  <dd>
                    {formatDate(item.purchaseDate)}
                    {item.purchaseDate ? (
                      <span className="block text-xs text-ink-muted">
                        {relativeTime(item.purchaseDate)}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Source</dt>
                  <dd>{item.sourceName ?? '—'}</dd>
                </div>
              </dl>
            </div>

            {item.photos.length > 1 ? (
              <div className="grid grid-cols-6 gap-2 border-t border-line px-5 py-4 sm:grid-cols-8">
                {item.photos.slice(1).map((p, i) => (
                  <div
                    key={p.id}
                    className="relative aspect-square overflow-hidden rounded-md border border-line bg-sunken"
                  >
                    <Image
                      src={p.url}
                      alt={`${item.title} photo ${i + 2}`}
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Description" />
            <div className="p-5">
              {item.description ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">
                  {item.description}
                </p>
              ) : (
                <p className="text-sm text-ink-muted">No description yet.</p>
              )}

              {item.conditionNotes ? (
                <div className="mt-4 border-t border-line pt-4">
                  <p className="mb-1 text-xs font-medium text-ink-secondary">Condition notes</p>
                  <p className="text-sm text-ink-secondary">{item.conditionNotes}</p>
                </div>
              ) : null}

              {Object.keys(specifics).length > 0 ? (
                <div className="mt-4 border-t border-line pt-4">
                  <p className="mb-2 text-xs font-medium text-ink-secondary">Item specifics</p>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {Object.entries(specifics).map(([k, v]) => (
                      <div key={k} className="flex gap-3 text-sm">
                        <dt className="w-1/3 shrink-0 text-ink-muted">{k}</dt>
                        <dd className="min-w-0 flex-1 break-words">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}

              {keywords.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-4">
                  {keywords.map((k) => (
                    <Badge key={k} tone="muted">
                      {k}
                    </Badge>
                  ))}
                </div>
              ) : null}

              {item.aiModel ? (
                <p className="mt-4 border-t border-line pt-3 text-xs text-ink-muted">
                  Draft generated by {item.aiModel}
                  {item.aiGeneratedAt ? ` ${relativeTime(item.aiGeneratedAt)}` : ''}, then
                  edited by you.
                </p>
              ) : null}
            </div>
          </Card>

          {/* --------------------------- Listings --------------------------- */}
          <Card>
            <CardHeader
              title="Listings"
              subtitle={`${item.listings.length} ${
                item.listings.length === 1 ? 'marketplace' : 'marketplaces'
              }`}
            />
            {item.listings.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <Package className="mx-auto mb-2 size-6 text-ink-muted" aria-hidden />
                <p className="text-sm text-ink">Not listed anywhere yet</p>
                <p className="mt-1 text-sm text-ink-muted">
                  Use the panel on the right to cross-list it.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-line">
                {item.listings.map((listing) => {
                  const packet = listing.payload as Record<string, unknown> | null;
                  return (
                    <div key={listing.id} className="p-5">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <MarketplaceTag marketplace={listing.marketplace} />
                          <ListingStatusBadge status={listing.status} />
                          <span className="text-sm text-ink-secondary tnum">
                            {formatMoney(listing.price)}
                          </span>
                        </div>
                        {listing.externalUrl ? (
                          <a
                            href={listing.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                          >
                            View on {listing.marketplace.toLowerCase()}
                            <ExternalLink className="size-3" />
                          </a>
                        ) : null}
                      </div>

                      {listing.lastError ? (
                        <Callout tone="critical" icon={<TriangleAlert className="size-4" />}>
                          {listing.lastError}
                        </Callout>
                      ) : null}

                      {packet ? (
                        <details className="group">
                          <summary className="cursor-pointer text-xs text-ink-muted hover:text-ink">
                            Copy-and-paste packet
                          </summary>
                          <div className="mt-3">
                            <ExportPacketView packet={packet} label={listing.marketplace} />
                          </div>
                        </details>
                      ) : null}

                      {listing.publishedAt ? (
                        <p className="mt-2 text-xs text-ink-muted">
                          Published {relativeTime(listing.publishedAt)}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* ----------------------------- Comps ---------------------------- */}
          <Card>
            <CardHeader
              title="Comparable listings"
              subtitle={
                item.compsUpdatedAt
                  ? `${item.comps.length} comps · researched ${relativeTime(item.compsUpdatedAt)}`
                  : 'No research run yet'
              }
            />
            <div className="p-5">
              {item.comps.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  No comps stored. Run research from the new-item flow, or add sold prices by
                  hand as you find them.
                </p>
              ) : (
                <>
                  <div className="mb-4 grid grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-ink-muted">Low (25th pct)</p>
                      <p className="text-sm tnum">
                        {item.compsLowPrice ? formatMoney(item.compsLowPrice) : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Median</p>
                      <p className="text-base font-semibold tnum">
                        {item.compsMedianPrice ? formatMoney(item.compsMedianPrice) : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">High (75th pct)</p>
                      <p className="text-sm tnum">
                        {item.compsHighPrice ? formatMoney(item.compsHighPrice) : '—'}
                      </p>
                    </div>
                  </div>

                  {soldComps.length === 0 && activeComps.length > 0 ? (
                    <div className="mb-4">
                      <Callout tone="warning" icon={<Info className="size-4" />}>
                        These are asking prices from active listings, not sold prices — they
                        run high. Sold data needs eBay Marketplace Insights access.
                      </Callout>
                    </div>
                  ) : null}

                  <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-surface">
                        <tr>
                          <th className="border-b border-line px-3 py-2 text-left text-xs font-medium text-ink-muted">
                            Listing
                          </th>
                          <th className="border-b border-line px-3 py-2 text-right text-xs font-medium text-ink-muted">
                            Price
                          </th>
                          <th className="border-b border-line px-3 py-2 text-right text-xs font-medium text-ink-muted">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {item.comps.map((c) => (
                          <tr key={c.id}>
                            <td className="max-w-[340px] border-b border-line px-3 py-1.5">
                              {c.url ? (
                                <a
                                  href={c.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block truncate hover:text-accent hover:underline"
                                  title={c.title}
                                >
                                  {c.title}
                                </a>
                              ) : (
                                <span className="block truncate" title={c.title}>
                                  {c.title}
                                </span>
                              )}
                            </td>
                            <td className="border-b border-line px-3 py-1.5 text-right tnum">
                              {formatMoney(c.price)}
                            </td>
                            <td className="border-b border-line px-3 py-1.5 text-right">
                              <Badge tone={c.isSold ? 'good' : 'muted'}>
                                {c.isSold ? 'Sold' : 'Active'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </Card>

          {/* --------------------------- Paperwork -------------------------- */}
          <Card>
            <CardHeader
              title="Receipts & documents"
              subtitle="What you paid for this item. A cost basis you typed is an assertion; the receipt behind it is evidence."
            />
            <AttachmentsPanel
              attachments={item.attachments.map((a) => ({
                id: a.id,
                kind: a.kind,
                filename: a.filename,
                mimeType: a.mimeType,
                bytes: a.bytes,
                notes: a.notes,
                createdAt: a.createdAt.toISOString(),
              }))}
              itemId={item.id}
              defaultKind="PURCHASE_RECEIPT"
            />
          </Card>

          {/* ----------------------------- Sales ---------------------------- */}
          {item.sales.length > 0 ? (
            <Card>
              <CardHeader
                title="Sales"
                subtitle={`${formatMoney(realizedProfit)} realized profit`}
              />
              <Table className="min-w-[560px]">
                <thead>
                  <tr>
                    <Th>Sold</Th>
                    <Th>Channel</Th>
                    <Th className="text-right">Gross</Th>
                    <Th className="text-right">Fees</Th>
                    <Th className="text-right">Profit</Th>
                    <Th className="text-right">Paperwork</Th>
                  </tr>
                </thead>
                <tbody>
                  {item.sales.map((sale, i) => {
                    const money = realized[i];
                    return (
                      <tr key={sale.id}>
                        <Td className="whitespace-nowrap text-sm text-ink-secondary">
                          {formatDate(sale.soldAt)}
                        </Td>
                        <Td>
                          <MarketplaceTag marketplace={sale.marketplace} />
                        </Td>
                        <Td className="text-right text-sm tnum">{formatMoney(money.gross)}</Td>
                        <Td className="text-right text-sm text-ink-secondary tnum">
                          −{formatMoney(money.fees + money.costs)}
                        </Td>
                        <Td className="text-right text-sm font-medium tnum">
                          <span
                            className={
                              money.profit >= 0 ? 'text-good-text' : 'text-critical-text'
                            }
                          >
                            {formatMoney(money.profit)}
                          </span>
                        </Td>
                        <Td className="text-right">
                          <SaleAttachments
                            saleId={sale.id}
                            label={`${MARKETPLACE_LABELS[sale.marketplace as Marketplace] ?? sale.marketplace} · ${formatDate(sale.soldAt)}${
                              sale.orderNumber ? ` · ${sale.orderNumber}` : ''
                            }`}
                            attachments={sale.attachments.map((a) => ({
                              id: a.id,
                              kind: a.kind,
                              filename: a.filename,
                              mimeType: a.mimeType,
                              bytes: a.bytes,
                              notes: a.notes,
                              createdAt: a.createdAt.toISOString(),
                            }))}
                          />
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Card>
          ) : null}
        </div>

        {/* ---------------------------- Right column -------------------------- */}
        <div className="space-y-3">
          <Card>
            <CardHeader title="Cross-list" subtitle="Push this item to your marketplaces." />
            <CrossListPanel
              itemId={item.id}
              adapters={adapters}
              defaultPrice={item.listPrice ?? item.compsMedianPrice ?? 0}
              costBasis={item.costBasis}
              existing={existingListings}
            />
          </Card>

          <Card>
            <CardHeader title="The numbers" />
            <div className="space-y-3 p-5 text-sm">
              <Row label="Cost basis" value={formatMoney(item.costBasis)} />
              <Row
                label="List price"
                value={item.listPrice ? formatMoney(item.listPrice) : '—'}
              />
              {item.compsMedianPrice ? (
                <Row
                  label="Comp median"
                  value={formatMoney(item.compsMedianPrice)}
                  hint={
                    item.listPrice
                      ? item.listPrice > item.compsMedianPrice
                        ? `You're asking ${formatPercent(
                            item.listPrice / item.compsMedianPrice - 1,
                            0,
                          )} above median`
                        : `You're asking ${formatPercent(
                            1 - item.listPrice / item.compsMedianPrice,
                            0,
                          )} below median`
                      : undefined
                  }
                />
              ) : null}

              {projection ? (
                <>
                  <div className="border-t border-line pt-3">
                    <Row
                      label="Est. fees at list"
                      value={`−${formatMoney(projection.fees)}`}
                    />
                    <div className="mt-3">
                      <Row
                        label="Projected profit"
                        value={formatMoney(projection.profit)}
                        emphasis={projection.profit >= 0 ? 'good' : 'bad'}
                        hint={
                          projection.margin !== null
                            ? `${formatPercent(projection.margin)} margin${
                                projection.roi !== null
                                  ? ` · ${formatPercent(projection.roi, 0)} ROI`
                                  : ''
                              }`
                            : undefined
                        }
                      />
                    </div>
                  </div>
                </>
              ) : null}

              {item.sales.length > 0 ? (
                <div className="border-t border-line pt-3">
                  <Row
                    label="Realized profit"
                    value={formatMoney(realizedProfit)}
                    emphasis={realizedProfit >= 0 ? 'good' : 'bad'}
                  />
                </div>
              ) : null}
            </div>
          </Card>

          {item.notes ? (
            <Card>
              <CardHeader title="Notes" />
              <p className="whitespace-pre-wrap p-5 text-sm text-ink-secondary">{item.notes}</p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: 'good' | 'bad';
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs text-ink-muted">{label}</span>
      <div className="text-right">
        <span
          className={[
            'font-medium tnum',
            emphasis === 'good'
              ? 'text-good-text'
              : emphasis === 'bad'
                ? 'text-critical-text'
                : 'text-ink',
          ].join(' ')}
        >
          {value}
        </span>
        {hint ? <span className="block text-[11px] text-ink-muted">{hint}</span> : null}
      </div>
    </div>
  );
}
