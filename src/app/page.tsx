import Link from 'next/link';
import { AlertTriangle, ArrowRight, PackageOpen, Timer, Wallet } from 'lucide-react';
import { getMissingCostSummary } from '@/lib/cogs';
import {
  getAgingInventory,
  getInventorySnapshot,
  getKpis,
  getMarketplaceBreakdown,
  getTimeSeries,
  getTopSales,
} from '@/lib/metrics';
import { formatMoney, formatPercent } from '@/lib/money';
import { formatDateShort } from '@/lib/utils';
import { Card, CardHeader, EmptyState, PageHeader, Table, Td, Th } from '@/components/ui';
import { StatTile } from '@/components/stat-tile';
import { RevenueChart } from '@/components/charts/revenue-chart';
import { MarketplaceChart } from '@/components/charts/marketplace-chart';
import { MarketplaceTag } from '@/components/status-badges';

// Numbers change whenever a sale is logged, so never serve a cached page.
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const [kpis, inventory, series, marketplaces, topSales, aging, missingCost] =
    await Promise.all([
      getKpis(30),
      getInventorySnapshot(),
      getTimeSeries(90),
      getMarketplaceBreakdown(90),
      getTopSales(6, 90),
      getAgingInventory(6),
      getMissingCostSummary(),
    ]);

  return (
    <div className="animate-in">
      <PageHeader
        title="Dashboard"
        subtitle="Last 30 days, compared with the 30 days before that."
      />

      {/* Sits above the figures because it qualifies every one of them: while
          sales are missing a cost, the profit tiles below are overstated. */}
      {missingCost.items > 0 ? (
        <Link
          href="/sales/costs"
          className="group mb-3 flex items-center gap-3 rounded-xl border border-warning/35 bg-warning/10 p-4 transition-colors hover:bg-warning/15"
        >
          <Wallet className="size-4 shrink-0 text-ink-secondary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink">
              <span className="font-semibold">{missingCost.items}</span>{' '}
              {missingCost.items === 1 ? 'imported sale is' : 'imported sales are'} missing
              a cost, so profit here is overstated by up to{' '}
              <span className="tnum font-semibold">
                {formatMoney(missingCost.overstatedProfit)}
              </span>
            </p>
            <p className="text-xs text-ink-secondary">
              Enter what those items cost you — a few seconds each.
            </p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-ink-secondary transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Revenue"
          value={formatMoney(kpis.revenue)}
          delta={kpis.revenueDelta}
          deltaLabel="vs prior 30d"
        />
        <StatTile
          label="Net profit"
          value={formatMoney(kpis.profit)}
          delta={kpis.profitDelta}
          deltaLabel="vs prior 30d"
          hint={kpis.margin !== null ? `${formatPercent(kpis.margin)} margin` : undefined}
        />
        <StatTile
          label="Items sold"
          value={String(kpis.unitsSold)}
          hint={
            kpis.avgSalePrice !== null
              ? `${formatMoney(kpis.avgSalePrice)} average sale`
              : 'No sales in this window'
          }
        />
        <StatTile
          label="Capital in unsold stock"
          value={formatMoney(inventory.capitalAtCost)}
          hint={`${inventory.unsoldUnits} units · ${formatMoney(
            inventory.potentialRevenue,
          )} at list`}
          upIsGood={false}
        />
      </div>

      {/* Things that need attention, shown only when there is something to say. */}
      {inventory.unlisted > 0 || inventory.agingOver90d > 0 ? (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {inventory.unlisted > 0 ? (
            <Link
              href="/inventory?filter=unlisted"
              className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:bg-hover"
            >
              <PackageOpen className="size-4 shrink-0 text-ink-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink">
                  <span className="font-semibold">{inventory.unlisted}</span>{' '}
                  {inventory.unlisted === 1 ? 'item is' : 'items are'} not listed anywhere
                </p>
                <p className="text-xs text-ink-muted">Nothing sells from a shelf.</p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : null}

          {inventory.agingOver90d > 0 ? (
            <Link
              href="/inventory?sort=oldest"
              className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:bg-hover"
            >
              <Timer className="size-4 shrink-0 text-ink-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink">
                  <span className="font-semibold">{inventory.agingOver90d}</span>{' '}
                  {inventory.agingOver90d === 1 ? 'item has' : 'items have'} been held 90+ days
                </p>
                <p className="text-xs text-ink-muted">Consider a price drop or a bundle.</p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Revenue and profit"
            subtitle="Weekly totals over the last 90 days"
          />
          <RevenueChart data={series} />
        </Card>

        <Card>
          <CardHeader title="Profit by marketplace" subtitle="Last 90 days" />
          <MarketplaceChart data={marketplaces} />
        </Card>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Best sales"
            subtitle="Ranked by profit, last 90 days"
            action={
              <Link
                href="/sales"
                className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
              >
                All sales
              </Link>
            }
          />
          {topSales.length === 0 ? (
            <EmptyState
              title="No sales yet"
              description="Log your first sale from an item page and it will appear here."
            />
          ) : (
            <Table className="min-w-[520px]">
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th>Sold</Th>
                  <Th className="text-right">Gross</Th>
                  <Th className="text-right">Profit</Th>
                </tr>
              </thead>
              <tbody>
                {topSales.map((sale, i) => (
                  <tr key={`${sale.id}-${i}`} className="transition-colors hover:bg-hover">
                    <Td className="max-w-[260px]">
                      <Link
                        href={`/inventory/${sale.id}`}
                        className="block truncate text-sm hover:text-accent"
                        title={sale.title}
                      >
                        {sale.title}
                      </Link>
                      <div className="mt-0.5">
                        <MarketplaceTag marketplace={sale.marketplace} />
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap text-sm text-ink-secondary">
                      {formatDateShort(sale.soldAt)}
                    </Td>
                    <Td className="text-right text-sm tnum">{formatMoney(sale.gross)}</Td>
                    <Td className="text-right text-sm font-medium tnum">
                      <span className={sale.profit >= 0 ? 'text-good-text' : 'text-critical-text'}>
                        {formatMoney(sale.profit)}
                      </span>
                      {sale.margin !== null ? (
                        <span className="block text-[11px] font-normal text-ink-muted">
                          {formatPercent(sale.margin, 0)}
                        </span>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Oldest unsold stock"
            subtitle="Money that has been sitting the longest"
            action={
              <Link
                href="/inventory"
                className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
              >
                All inventory
              </Link>
            }
          />
          {aging.length === 0 ? (
            <EmptyState
              title="Nothing aging"
              description="Every item either sold or was bought recently."
            />
          ) : (
            <Table className="min-w-[520px]">
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th className="text-right">Held</Th>
                  <Th className="text-right">Cost</Th>
                  <Th className="text-right">Live on</Th>
                </tr>
              </thead>
              <tbody>
                {aging.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-hover">
                    <Td className="max-w-[240px]">
                      <Link
                        href={`/inventory/${item.id}`}
                        className="block truncate text-sm hover:text-accent"
                        title={item.title}
                      >
                        {item.title}
                      </Link>
                      <span className="text-[11px] text-ink-muted">{item.sku}</span>
                    </Td>
                    <Td className="text-right text-sm tnum">
                      <span className={item.daysHeld > 90 ? 'text-critical-text' : undefined}>
                        {item.daysHeld}d
                      </span>
                    </Td>
                    <Td className="text-right text-sm tnum">{formatMoney(item.costBasis)}</Td>
                    <Td className="text-right text-sm tnum">
                      {item.liveOn === 0 ? (
                        <span className="inline-flex items-center gap-1 text-critical-text">
                          <AlertTriangle className="size-3" aria-hidden />
                          none
                        </span>
                      ) : (
                        `${item.liveOn}`
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}
