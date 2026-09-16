import Link from 'next/link';
import { ArrowRight, Download, Wallet } from 'lucide-react';
import { prisma } from '@/lib/db';
import { getMissingCostSummary } from '@/lib/cogs';
import { computeSaleMoney, formatMoney, formatPercent, sumMoney } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { Button, Card, EmptyState, PageHeader, Table, Td, Th } from '@/components/ui';
import { StatTile } from '@/components/stat-tile';
import { MarketplaceTag } from '@/components/status-badges';
import { MARKETPLACE_LABELS, type Marketplace } from '@/lib/enums';
import { SaleAttachments } from '@/app/inventory/[id]/sale-attachments';

export const dynamic = 'force-dynamic';

const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '12 months' },
  { days: 0, label: 'All time' },
];

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; marketplace?: string }>;
}) {
  const params = await searchParams;
  const days = Number(params.range ?? 90);
  const marketplaceFilter = params.marketplace;

  const missingCost = await getMissingCostSummary();

  const sales = await prisma.sale.findMany({
    where: {
      ...(days > 0
        ? { soldAt: { gte: new Date(Date.now() - days * 86_400_000) } }
        : {}),
      ...(marketplaceFilter ? { marketplace: marketplaceFilter } : {}),
    },
    include: {
      item: { select: { id: true, title: true, sku: true } },
      attachments: { orderBy: { createdAt: 'desc' } },
    },
    orderBy: { soldAt: 'desc' },
  });

  const rows = sales.map((s) => ({ sale: s, money: computeSaleMoney(s) }));

  const totals = {
    gross: sumMoney(rows.map((r) => r.money.gross)),
    fees: sumMoney(rows.map((r) => r.money.fees)),
    shipping: sumMoney(rows.map((r) => r.money.costs)),
    cogs: sumMoney(rows.map((r) => r.sale.costBasis)),
    profit: sumMoney(rows.map((r) => r.money.profit)),
  };
  const margin = totals.gross === 0 ? null : totals.profit / totals.gross;

  const marketplaces = [...new Set(sales.map((s) => s.marketplace))];

  return (
    <div className="animate-in">
      <PageHeader
        title="Sales"
        subtitle="Every sale, with the fees and shipping netted out."
        action={
          <Link href="/sales/import">
            <Button variant="primary">
              <Download className="size-4" />
              Import past sales
            </Button>
          </Link>
        }
      />

      {missingCost.items > 0 ? (
        <Link
          href="/sales/costs"
          className="group mb-4 flex items-center gap-3 rounded-xl border border-warning/35 bg-warning/10 p-4 transition-colors hover:bg-warning/15"
        >
          <Wallet className="size-4 shrink-0 text-ink-secondary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink">
              <span className="font-semibold">{missingCost.sales}</span>{' '}
              {missingCost.sales === 1 ? 'sale has' : 'sales have'} no cost recorded —
              their profit below is the full{' '}
              <span className="tnum font-semibold">
                {formatMoney(missingCost.overstatedProfit)}
              </span>
            </p>
            <p className="text-xs text-ink-secondary">
              Fill in what those items cost you to make these numbers real.
            </p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-ink-secondary transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : null}

      {/* Filters in one row above the content. */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
          {RANGES.map((r) => {
            const active = days === r.days;
            const qs = new URLSearchParams();
            if (r.days) qs.set('range', String(r.days));
            else qs.set('range', '0');
            if (marketplaceFilter) qs.set('marketplace', marketplaceFilter);
            return (
              <Link
                key={r.days}
                href={`/sales?${qs}`}
                aria-current={active ? 'true' : undefined}
                className={
                  active
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {r.label}
              </Link>
            );
          })}
        </div>

        {marketplaces.length > 1 || marketplaceFilter ? (
          <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
            <Link
              href={`/sales?range=${days}`}
              className={
                !marketplaceFilter
                  ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                  : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
              }
            >
              All channels
            </Link>
            {marketplaces.map((m) => (
              <Link
                key={m}
                href={`/sales?range=${days}&marketplace=${m}`}
                className={
                  marketplaceFilter === m
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {MARKETPLACE_LABELS[m as Marketplace] ?? m}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatTile label="Gross" value={formatMoney(totals.gross)} />
        <StatTile label="Fees" value={formatMoney(-totals.fees)} upIsGood={false} />
        <StatTile label="Shipping" value={formatMoney(-totals.shipping)} upIsGood={false} />
        <StatTile label="Cost of goods" value={formatMoney(-totals.cogs)} upIsGood={false} />
        <StatTile
          label="Net profit"
          value={formatMoney(totals.profit)}
          hint={margin !== null ? `${formatPercent(margin)} margin` : undefined}
        />
      </div>

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            title="No sales in this period"
            description="Log a sale from any item's page to start building the record."
          />
        ) : (
          <Table className="min-w-[900px]">
            <thead>
              <tr>
                <Th>Item</Th>
                <Th>Channel</Th>
                <Th>Sold</Th>
                <Th className="text-right">Price</Th>
                <Th className="text-right">Fees</Th>
                <Th className="text-right">Ship</Th>
                <Th className="text-right">Cost</Th>
                <Th className="text-right">Profit</Th>
                <Th className="text-right">Paperwork</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ sale, money }) => (
                <tr key={sale.id} className="transition-colors hover:bg-hover">
                  <Td className="max-w-[300px]">
                    <Link
                      href={`/inventory/${sale.item.id}`}
                      className="block truncate text-sm hover:text-accent"
                      title={sale.item.title}
                    >
                      {sale.item.title}
                    </Link>
                    <span className="text-[11px] text-ink-muted">
                      {sale.item.sku}
                      {sale.orderNumber ? ` · ${sale.orderNumber}` : ''}
                    </span>
                  </Td>
                  <Td>
                    <MarketplaceTag marketplace={sale.marketplace} />
                  </Td>
                  <Td className="whitespace-nowrap text-sm text-ink-secondary">
                    {formatDate(sale.soldAt)}
                  </Td>
                  <Td className="text-right text-sm tnum">
                    {formatMoney(sale.salePrice)}
                    {sale.shippingCharged > 0 ? (
                      <span className="block text-[11px] text-ink-muted">
                        +{formatMoney(sale.shippingCharged)} ship
                      </span>
                    ) : null}
                  </Td>
                  <Td className="text-right text-sm text-ink-secondary tnum">
                    {money.fees > 0 ? `−${formatMoney(money.fees)}` : '—'}
                  </Td>
                  <Td className="text-right text-sm text-ink-secondary tnum">
                    {money.costs > 0 ? `−${formatMoney(money.costs)}` : '—'}
                  </Td>
                  <Td className="text-right text-sm text-ink-secondary tnum">
                    {sale.costBasis > 0 ? `−${formatMoney(sale.costBasis)}` : '—'}
                  </Td>
                  <Td className="text-right text-sm font-medium tnum">
                    <span
                      className={money.profit >= 0 ? 'text-good-text' : 'text-critical-text'}
                    >
                      {formatMoney(money.profit)}
                    </span>
                    {money.margin !== null ? (
                      <span className="block text-[11px] font-normal text-ink-muted">
                        {formatPercent(money.margin, 0)}
                      </span>
                    ) : null}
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
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
