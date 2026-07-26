import Link from 'next/link';
import { prisma } from '@/lib/db';
import { formatMoney, sumMoney } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from '@/components/ui';
import { StatTile } from '@/components/stat-tile';
import { NewTransactionForm } from './new-transaction-form';
import {
  TRANSACTION_TYPE_LABELS,
  type TransactionType,
} from '@/lib/enums';

export const dynamic = 'force-dynamic';

const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '12 months' },
  { days: 0, label: 'All time' },
];

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; type?: string }>;
}) {
  const params = await searchParams;
  const days = Number(params.range ?? 90);
  const typeFilter = params.type;

  const transactions = await prisma.transaction.findMany({
    where: {
      ...(days > 0 ? { date: { gte: new Date(Date.now() - days * 86_400_000) } } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
    },
    include: { item: { select: { id: true, sku: true } } },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });

  const inflow = sumMoney(transactions.filter((t) => t.amount > 0).map((t) => t.amount));
  const outflow = sumMoney(transactions.filter((t) => t.amount < 0).map((t) => -t.amount));
  const net = sumMoney([inflow, -outflow]);

  // Running balance, computed oldest-first then displayed newest-first.
  const oldestFirst = [...transactions].reverse();
  let running = 0;
  const balances = new Map<string, number>();
  for (const t of oldestFirst) {
    running = sumMoney([running, t.amount]);
    balances.set(t.id, running);
  }

  const presentTypes = [...new Set(transactions.map((t) => t.type))];

  return (
    <div className="animate-in">
      <PageHeader
        title="Transactions"
        subtitle="Cash in and out. Sales post here automatically; add anything else by hand."
        action={<NewTransactionForm />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
          {RANGES.map((r) => {
            const qs = new URLSearchParams({ range: String(r.days) });
            if (typeFilter) qs.set('type', typeFilter);
            return (
              <Link
                key={r.days}
                href={`/transactions?${qs}`}
                className={
                  days === r.days
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {r.label}
              </Link>
            );
          })}
        </div>

        {presentTypes.length > 1 || typeFilter ? (
          <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-sunken p-0.5">
            <Link
              href={`/transactions?range=${days}`}
              className={
                !typeFilter
                  ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                  : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
              }
            >
              All types
            </Link>
            {presentTypes.map((t) => (
              <Link
                key={t}
                href={`/transactions?range=${days}&type=${t}`}
                className={
                  typeFilter === t
                    ? 'rounded-md bg-surface-raised px-3 py-1 text-xs font-medium text-ink shadow-card'
                    : 'rounded-md px-3 py-1 text-xs text-ink-secondary hover:text-ink'
                }
              >
                {TRANSACTION_TYPE_LABELS[t as TransactionType] ?? t}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Money in" value={formatMoney(inflow)} />
        <StatTile label="Money out" value={formatMoney(-outflow)} upIsGood={false} />
        <StatTile
          label="Net cash"
          value={formatMoney(net)}
          hint={`${transactions.length} entries in this period`}
        />
      </div>

      <Card>
        {transactions.length === 0 ? (
          <EmptyState
            title="No transactions in this period"
            description="Sales and inventory purchases post here automatically."
          />
        ) : (
          <Table className="min-w-[760px]">
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Description</Th>
                <Th>Type</Th>
                <Th className="text-right">Amount</Th>
                <Th className="text-right">Balance</Th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id} className="transition-colors hover:bg-hover">
                  <Td className="whitespace-nowrap text-sm text-ink-secondary">
                    {formatDate(t.date)}
                  </Td>
                  <Td className="max-w-[380px]">
                    <span className="block truncate text-sm" title={t.description}>
                      {t.description}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      {t.category ?? 'Uncategorized'}
                      {t.item ? ' · ' : ''}
                      {t.item ? (
                        <Link
                          href={`/inventory/${t.item.id}`}
                          className="hover:text-accent hover:underline"
                        >
                          {t.item.sku}
                        </Link>
                      ) : null}
                    </span>
                  </Td>
                  <Td>
                    <Badge tone={t.origin === 'AUTO' ? 'muted' : 'neutral'}>
                      {TRANSACTION_TYPE_LABELS[t.type as TransactionType] ?? t.type}
                    </Badge>
                  </Td>
                  <Td className="text-right text-sm font-medium tnum">
                    <span className={t.amount >= 0 ? 'text-good-text' : 'text-ink'}>
                      {t.amount >= 0 ? '+' : '−'}
                      {formatMoney(Math.abs(t.amount))}
                    </span>
                  </Td>
                  <Td className="text-right text-sm text-ink-secondary tnum">
                    {formatMoney(balances.get(t.id) ?? 0)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {transactions.length === 500 ? (
        <p className="mt-3 text-xs text-ink-muted">
          Showing the 500 most recent entries. Narrow the date range to see older ones.
        </p>
      ) : null}
    </div>
  );
}
