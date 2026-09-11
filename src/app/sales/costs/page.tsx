import Link from 'next/link';
import { getMissingCostSummary, isBundleTitle, listItemsMissingCost } from '@/lib/cogs';
import { formatMoney } from '@/lib/money';
import { PageHeader } from '@/components/ui';
import { CostQueue, type QueueItem } from './cost-queue';

export const dynamic = 'force-dynamic';

export default async function CostBackfillPage() {
  const [items, summary] = await Promise.all([
    listItemsMissingCost(),
    getMissingCostSummary(),
  ]);

  // Dates can't cross the server/client boundary as Date objects.
  const queue: QueueItem[] = items.map((item) => ({
    itemId: item.itemId,
    title: item.title,
    sku: item.sku,
    photoUrl: item.photoUrl,
    isBundle: isBundleTitle(item.title),
    unitsSold: item.unitsSold,
    netProceeds: item.netProceeds,
    sales: item.sales.map((s) => ({
      id: s.id,
      marketplace: s.marketplace,
      orderNumber: s.orderNumber,
      soldAt: s.soldAt.toISOString(),
      quantity: s.quantity,
      salePrice: s.salePrice,
      netProceeds: s.netProceeds,
    })),
  }));

  return (
    <div className="animate-in mx-auto max-w-3xl">
      <div className="mb-4">
        <Link
          href="/sales"
          className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
        >
          ← Sales
        </Link>
      </div>

      <PageHeader
        title="Fill in missing costs"
        subtitle={
          queue.length > 0 ? (
            <>
              eBay and Mercari know what your sales made, never what the goods cost.{' '}
              <strong className="font-medium text-ink">
                {summary.items} {summary.items === 1 ? 'item' : 'items'}
              </strong>{' '}
              are still booked as {formatMoney(summary.overstatedProfit)} of pure profit.
            </>
          ) : (
            'Every imported sale has a cost behind it.'
          )
        }
      />

      {/* Always mounted, empty case included: the component holds the session's
          progress, and finishing triggers a refresh that would otherwise swap
          its summary out for a server-rendered empty state. */}
      <CostQueue items={queue} />
    </div>
  );
}
