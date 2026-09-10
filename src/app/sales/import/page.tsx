import Link from 'next/link';
import { AlertTriangle, History } from 'lucide-react';
import { prisma } from '@/lib/db';
import { countSalesMissingCost } from '@/lib/sync/import';
import { Badge, Callout, Card, CardHeader, PageHeader, Table, Td, Th } from '@/components/ui';
import { MarketplaceTag } from '@/components/status-badges';
import { relativeTime } from '@/lib/utils';
import { EbaySyncPanel } from './ebay-sync-panel';
import { CsvImportPanel } from './csv-import-panel';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const [ebayConnection, lastEbaySync, runs, missingCost] = await Promise.all([
    prisma.marketplaceConnection.findUnique({ where: { marketplace: 'EBAY' } }),
    prisma.syncRun.findFirst({
      where: { marketplace: 'EBAY', source: 'EBAY_API', status: 'COMPLETE' },
      orderBy: { startedAt: 'desc' },
    }),
    prisma.syncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 12 }),
    countSalesMissingCost(),
  ]);

  return (
    <div className="animate-in mx-auto max-w-4xl">
      <div className="mb-4">
        <Link
          href="/sales"
          className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
        >
          ← Sales
        </Link>
      </div>

      <PageHeader
        title="Import past sales"
        subtitle="Pull in completed orders so your history and profit numbers cover everything, not just what you've sold since installing this."
      />

      {missingCost > 0 ? (
        <div className="mb-3">
          <Callout
            tone="warning"
            icon={<AlertTriangle className="size-4" />}
            title={`${missingCost} imported ${missingCost === 1 ? 'sale has' : 'sales have'} no cost basis`}
          >
            <p>
              Profit on those reads as pure revenue because nothing records what the item
              cost you.{' '}
              <Link href="/sales/costs" className="font-medium text-accent hover:underline">
                Enter them one by one
              </Link>{' '}
              — it takes a few seconds each, and it is the difference between a number
              that looks good and a number you can trust.
            </p>
          </Callout>
        </div>
      ) : null}

      <div className="space-y-3">
        <Card>
          <CardHeader
            title="eBay — automatic"
            subtitle="Direct from the eBay API, with the real fees they charged."
            action={
              ebayConnection?.status === 'CONNECTED' ? (
                <Badge tone="good">Connected</Badge>
              ) : (
                <Badge tone="warning">Not connected</Badge>
              )
            }
          />
          <EbaySyncPanel
            connected={ebayConnection?.status === 'CONNECTED'}
            lastSyncedAt={lastEbaySync?.startedAt ?? null}
          />
        </Card>

        <Card>
          <CardHeader
            title="CSV — any marketplace"
            subtitle="Mercari, Poshmark, Depop, and Facebook have no public sales API, so their exports are the way in. Works for old eBay history too."
          />
          <CsvImportPanel />
        </Card>

        <Card>
          <CardHeader
            title="Import history"
            subtitle="Every run, so you can see what came from where."
          />
          {runs.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <History className="mx-auto mb-2 size-6 text-ink-muted" aria-hidden />
              <p className="text-sm text-ink-muted">Nothing imported yet.</p>
            </div>
          ) : (
            <Table className="min-w-[680px]">
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Source</Th>
                  <Th>Status</Th>
                  <Th className="text-right">New</Th>
                  <Th className="text-right">Updated</Th>
                  <Th className="text-right">Failed</Th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <Td className="whitespace-nowrap text-sm text-ink-secondary">
                      {relativeTime(run.startedAt)}
                    </Td>
                    <Td>
                      <div className="flex flex-col gap-0.5">
                        <MarketplaceTag marketplace={run.marketplace} />
                        <span className="text-[11px] text-ink-muted">
                          {run.source === 'EBAY_API' ? 'API sync' : run.filename || 'CSV'}
                        </span>
                      </div>
                    </Td>
                    <Td>
                      <Badge
                        tone={
                          run.status === 'COMPLETE'
                            ? 'good'
                            : run.status === 'FAILED'
                              ? 'critical'
                              : 'neutral'
                        }
                      >
                        {run.status.toLowerCase()}
                      </Badge>
                    </Td>
                    <Td className="text-right text-sm tnum">{run.imported}</Td>
                    <Td className="text-right text-sm text-ink-secondary tnum">
                      {run.updated}
                    </Td>
                    <Td className="text-right text-sm tnum">
                      <span className={run.failed > 0 ? 'text-critical-text' : 'text-ink-muted'}>
                        {run.failed}
                      </span>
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
