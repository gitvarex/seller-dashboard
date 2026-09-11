'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CornerDownLeft,
  Gift,
  HelpCircle,
  Layers,
  Package,
  Undo2,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Field, Input, Spinner } from '@/components/ui';
import { MarketplaceTag } from '@/components/status-badges';
import { formatMoney } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { findSimilarTitles } from '@/lib/title-match';
import { confirmCost, markCostUnknown } from './actions';

/** Serializable mirror of PendingCostItem — dates cross the boundary as ISO. */
export interface QueueItem {
  itemId: string;
  title: string;
  sku: string;
  photoUrl: string | null;
  unitsSold: number;
  netProceeds: number;
  /** Bundles never merge with each other; see groupOf. */
  isBundle: boolean;
  sales: {
    id: string;
    marketplace: string;
    orderNumber: string | null;
    soldAt: string;
    quantity: number;
    salePrice: number;
    netProceeds: number;
  }[];
}

/** One question: a single item, or every sale of the same product. */
interface Group {
  key: string;
  title: string;
  items: QueueItem[];
  isBundle: boolean;
  unitsSold: number;
  salesCount: number;
  netProceeds: number;
  salePrice: number;
  photoUrl: string | null;
  marketplace: string | null;
  firstSoldAt: string;
  lastSoldAt: string;
}

type Outcome = { kind: 'cost'; unitCost: number } | { kind: 'unknown' };

interface Answered {
  /** The card, plus any look-alikes ticked to share its cost. */
  groups: Group[];
  outcome: Outcome;
  /** Profit this answer took off the books, for the running tally. */
  correction: number;
}

function groupOf(item: QueueItem, grouped: boolean): string {
  // Bundles key on identity even when grouping is on. Two "Bundle for Sam"
  // orders are different goods that happen to share a name, and forcing one
  // cost onto both would be wrong in a way nothing downstream could detect.
  if (!grouped || item.isBundle) return `one:${item.itemId}`;
  return `title:${item.title.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function buildGroups(items: QueueItem[], grouped: boolean): Group[] {
  const byKey = new Map<string, QueueItem[]>();
  for (const item of items) {
    const key = groupOf(item, grouped);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(item);
    else byKey.set(key, [item]);
  }

  const groups: Group[] = [...byKey.entries()].map(([key, groupItems]) => {
    const sales = groupItems.flatMap((i) => i.sales);
    const dates = sales.map((s) => s.soldAt).sort();
    return {
      key,
      title: groupItems[0].title,
      items: groupItems,
      isBundle: groupItems[0].isBundle,
      unitsSold: groupItems.reduce((n, i) => n + i.unitsSold, 0),
      salesCount: sales.length,
      netProceeds: groupItems.reduce((n, i) => n + i.netProceeds, 0),
      salePrice: sales.reduce((n, s) => n + s.salePrice, 0),
      photoUrl: groupItems.find((i) => i.photoUrl)?.photoUrl ?? null,
      marketplace: sales[0]?.marketplace ?? null,
      firstSoldAt: dates[0] ?? '',
      lastSoldAt: dates[dates.length - 1] ?? '',
    };
  });

  // Oldest first: the tail of an import is what a seller remembers least well.
  return groups.sort((a, b) => a.firstSoldAt.localeCompare(b.firstSoldAt));
}

/**
 * One question at a time, answerable from the keyboard.
 *
 * The bet this screen makes: the seller has a hundred of these to get through,
 * so every extra click is paid a hundred times. Type a number, press Enter,
 * next card. Everything else — the detail fields, the sales behind a group,
 * the item link — stays out of that path until it's asked for.
 *
 * Progress is tracked by which items are answered rather than by an index into
 * a list. The list shrinks as it's worked, and an index into a shrinking list
 * silently skips whatever slides into the vacated slot.
 */
export function CostQueue({ items }: { items: QueueItem[] }) {
  const router = useRouter();

  // Snapshot once: the server only returns items still needing an answer, so
  // the prop changes underneath as work is done.
  const [queue] = React.useState(items);

  const [grouped, setGrouped] = React.useState(true);
  const [answeredIds, setAnsweredIds] = React.useState<Set<string>>(new Set());
  const [history, setHistory] = React.useState<Answered[]>([]);
  const [cost, setCost] = React.useState('');
  const [purchaseDate, setPurchaseDate] = React.useState('');
  const [sourceName, setSourceName] = React.useState('');
  const [showDetail, setShowDetail] = React.useState(false);
  const [showSales, setShowSales] = React.useState(false);
  /** Suggested look-alikes the seller has ticked to share this cost. */
  const [alsoApply, setAlsoApply] = React.useState<Set<string>>(new Set());
  const [showSimilar, setShowSimilar] = React.useState(false);
  // True while re-answering a card reached by Undo: its figures are already
  // written, so saving again has to overwrite rather than fill a blank.
  const [correcting, setCorrecting] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);

  const remaining = React.useMemo(
    () => queue.filter((i) => !answeredIds.has(i.itemId)),
    [queue, answeredIds],
  );
  const groups = React.useMemo(() => buildGroups(remaining, grouped), [remaining, grouped]);
  const current = groups[0];
  const done = remaining.length === 0;

  /**
   * Look-alikes that may share this cost.
   *
   * Suggestions only — nothing is applied unless ticked. See findSimilarTitles
   * for why no threshold makes auto-applying safe.
   */
  const similar = React.useMemo(
    () => (current ? findSimilarTitles(current, groups) : []),
    [current, groups],
  );

  // How much grouping is actually saving, for the toggle's label.
  const groupedCount = React.useMemo(
    () => buildGroups(queue, true).length,
    [queue],
  );
  const groupingHelps = groupedCount < queue.length;

  React.useEffect(() => {
    if (!done) inputRef.current?.focus();
  }, [current?.key, done]);

  // Refresh once at the end so the banners elsewhere reflect the corrected
  // figures. This component keeps its own state across a refresh, so the
  // summary survives it.
  React.useEffect(() => {
    if (done && queue.length > 0) router.refresh();
  }, [done, queue.length, router]);

  const totalCorrection = history.reduce((sum, a) => sum + a.correction, 0);

  // Progress counts sales, not items: one item can carry twenty of them, and
  // "3 of 109" would understate the work done on a heavily repeated product.
  const totalSales = React.useMemo(
    () => queue.reduce((n, i) => n + i.sales.length, 0),
    [queue],
  );
  const salesDone = React.useMemo(
    () => queue.filter((i) => answeredIds.has(i.itemId)).reduce((n, i) => n + i.sales.length, 0),
    [queue, answeredIds],
  );

  function resetFields() {
    setCost('');
    setPurchaseDate('');
    setSourceName('');
    setShowDetail(false);
    setShowSales(false);
    setAlsoApply(new Set());
    setShowSimilar(false);
    setError(null);
    setCorrecting(false);
  }

  function advance(answeredGroups: Group[], outcome: Outcome, correction: number) {
    setAnsweredIds((prev) => {
      const next = new Set(prev);
      for (const g of answeredGroups) for (const item of g.items) next.add(item.itemId);
      return next;
    });
    setHistory((prev) => [...prev, { groups: answeredGroups, outcome, correction }]);
    resetFields();
  }

  function submitCost(value: number) {
    if (!current) return;
    const targets = [current, ...similar.filter((g) => alsoApply.has(g.key))];
    setError(null);

    startTransition(async () => {
      const result = await confirmCost({
        itemIds: targets.flatMap((g) => g.items.map((i) => i.itemId)),
        unitCost: value,
        ...(purchaseDate ? { purchaseDate } : {}),
        ...(sourceName ? { sourceName } : {}),
        overwrite: correcting,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      advance(targets, { kind: 'cost', unitCost: value }, result.profitCorrection);
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(cost);
    if (cost.trim() === '' || Number.isNaN(value)) {
      setError('Enter what this cost you, or use one of the buttons below.');
      inputRef.current?.focus();
      return;
    }
    if (value < 0) {
      setError('A cost cannot be negative.');
      return;
    }
    submitCost(value);
  }

  function handleUnknown() {
    if (!current) return;
    // Parking is about this one card; look-alikes stay in the queue.
    const group = current;
    setError(null);
    startTransition(async () => {
      const result = await markCostUnknown(group.items.map((i) => i.itemId));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      advance([group], { kind: 'unknown' }, 0);
    });
  }

  /**
   * Step back onto the previous card so a mistyped number can be redone.
   *
   * Those items were already written, so re-answering has to overwrite the
   * figure this queue itself just set — otherwise the correction would update
   * the item and leave the wrong number on the sale.
   */
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((prev) => prev.slice(0, -1));
    setAnsweredIds((prev) => {
      const next = new Set(prev);
      for (const g of last.groups) for (const item of g.items) next.delete(item.itemId);
      return next;
    });
    setCost(last.outcome.kind === 'cost' ? String(last.outcome.unitCost) : '');
    setError(null);
    setCorrecting(true);
    requestAnimationFrame(() => inputRef.current?.select());
  }

  // Nothing was owed when this loaded. Checked against the snapshot, not the
  // live prop, so finishing the queue doesn't flip the summary into this.
  if (queue.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<CheckCircle2 className="size-6 text-good-text" />}
          title="Nothing is missing a cost"
          description="Every imported sale has an answer on file, so the profit figures across the dashboard are real. Import more history and anything unmatched will queue up here."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/sales/import">
                <Button variant="primary">Import past sales</Button>
              </Link>
              <Link href="/sales">
                <Button variant="secondary">Back to sales</Button>
              </Link>
            </div>
          }
        />
      </Card>
    );
  }

  if (done || !current) {
    return (
      <Summary
        history={history}
        totalCorrection={totalCorrection}
        onUndo={history.length > 0 ? undo : undefined}
      />
    );
  }

  const typed = Number(cost);
  const validPreview = cost.trim() !== '' && !Number.isNaN(typed) && typed >= 0;
  // What profit becomes once this cost is admitted, across the whole group.
  const projectedProfit = validPreview
    ? current.netProceeds - typed * current.unitsSold
    : null;
  const losesMoney = projectedProfit !== null && projectedProfit < 0;
  const isGroup = current.items.length > 1 || current.salesCount > 1;
  const selectedCount = similar.filter((g) => alsoApply.has(g.key)).length;

  return (
    <div className="space-y-3">
      <Progress
        done={salesDone}
        total={totalSales}
        groupsLeft={groups.length}
        totalCorrection={totalCorrection}
        onUndo={history.length > 0 && !pending ? undo : undefined}
        grouped={grouped}
        onToggleGrouped={groupingHelps ? () => setGrouped((g) => !g) : undefined}
      />

      <Card key={current.key} className="animate-in overflow-hidden">
        <div className={cn('grid gap-0', current.photoUrl && 'sm:grid-cols-[180px_1fr]')}>
          {current.photoUrl ? (
            <div className="relative hidden border-r border-line bg-sunken sm:block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current.photoUrl} alt="" className="absolute inset-0 size-full object-cover" />
            </div>
          ) : null}

          <div className="min-w-0 p-5">
            <div className="flex flex-wrap items-center gap-2">
              {current.marketplace ? <MarketplaceTag marketplace={current.marketplace} /> : null}
              <span className="text-xs text-ink-muted">·</span>
              <span className="text-xs text-ink-muted">
                {isGroup && current.firstSoldAt !== current.lastSoldAt
                  ? `${formatDate(current.firstSoldAt)} — ${formatDate(current.lastSoldAt)}`
                  : `sold ${formatDate(current.firstSoldAt)}`}
              </span>
              {isGroup ? (
                <Badge tone="accent">
                  <Layers className="size-3" aria-hidden />
                  {current.salesCount} sales
                </Badge>
              ) : null}
              {current.isBundle ? <Badge tone="warning">Bundle</Badge> : null}
            </div>

            <h2 className="mt-2 text-base leading-snug font-semibold tracking-tight text-ink">
              {current.title}
            </h2>

            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">
                  {isGroup ? 'Sold for (all)' : 'Sold for'}
                </dt>
                <dd className="tnum font-medium text-ink">{formatMoney(current.salePrice)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">After fees &amp; postage</dt>
                <dd className="tnum font-medium text-ink">{formatMoney(current.netProceeds)}</dd>
              </div>
              {isGroup ? (
                <div>
                  <dt className="text-xs text-ink-muted">Units</dt>
                  <dd className="tnum font-medium text-ink">{current.unitsSold}</dd>
                </div>
              ) : null}
            </dl>

            {current.isBundle ? (
              <p className="mt-3 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-ink-secondary">
                <strong className="font-medium text-ink">This was a multi-item order.</strong>{' '}
                The marketplace collapsed it into one line and its export doesn&apos;t say
                what was inside, so enter the <em>combined</em> cost of everything that went
                in. Order profit stays exactly right; only per-item detail inside the bundle
                is lost, and no export can bring that back.
              </p>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-5">
              <label htmlFor="unit-cost" className="block text-sm font-medium text-ink">
                {current.isBundle
                  ? 'What did everything in this bundle cost you?'
                  : `What did ${isGroup ? 'one of these' : 'this'} cost you${
                      !isGroup && current.unitsSold > 1 ? ', per unit' : ''
                    }?`}
              </label>
              {isGroup ? (
                <p className="mt-0.5 text-xs text-ink-muted">
                  Applies to all {current.salesCount} sales of this item.
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="relative">
                  <span
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg text-ink-muted"
                  >
                    $
                  </span>
                  <Input
                    id="unit-cost"
                    ref={inputRef}
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    inputMode="decimal"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    autoComplete="off"
                    disabled={pending}
                    aria-describedby="cost-help"
                    className="no-spin tnum h-12 w-44 pl-8 text-lg"
                  />
                </div>

                <Button type="submit" variant="primary" className="h-12 px-5" disabled={pending}>
                  {pending ? <Spinner /> : <Check className="size-4" />}
                  {selectedCount > 0
                    ? `Save ${selectedCount + 1} items`
                    : isGroup
                      ? `Save all ${current.salesCount}`
                      : 'Save & next'}
                  <kbd className="ml-1 hidden rounded border border-accent-ink/25 px-1 text-[10px] opacity-80 sm:inline">
                    ↵
                  </kbd>
                </Button>
              </div>

              <p id="cost-help" className="mt-2.5 min-h-5 text-xs">
                {projectedProfit !== null ? (
                  <span className={losesMoney ? 'text-critical-text' : 'text-ink-secondary'}>
                    Profit {isGroup ? 'across these' : 'on this'} becomes{' '}
                    <strong className="tnum font-semibold">{formatMoney(projectedProfit)}</strong>
                    {losesMoney
                      ? isGroup
                        ? ' — these lost money.'
                        : ' — this one lost money.'
                      : '.'}
                  </span>
                ) : (
                  <span className="text-ink-muted">
                    Booked as {formatMoney(current.netProceeds)} of pure profit until you say.
                  </span>
                )}
              </p>

              {error ? (
                <p role="alert" className="mt-2 text-xs text-critical-text">
                  {error}
                </p>
              ) : null}

              {similar.length > 0 ? (
                <div className="mt-4 rounded-lg border border-line bg-sunken p-3">
                  <button
                    type="button"
                    onClick={() => setShowSimilar((v) => !v)}
                    aria-expanded={showSimilar}
                    className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-ink"
                  >
                    <ChevronDown
                      className={cn('size-3.5 transition-transform', showSimilar && 'rotate-180')}
                      aria-hidden
                    />
                    {similar.length} similar {similar.length === 1 ? 'item' : 'items'} — same
                    cost?
                    {selectedCount > 0 ? (
                      <Badge tone="accent" className="ml-1">
                        {selectedCount} selected
                      </Badge>
                    ) : null}
                  </button>

                  {showSimilar ? (
                    <>
                      <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
                        Matched on wording, so colours and pack sizes turn up here too. Tick
                        only the ones that really cost you the same.
                      </p>
                      <ul className="mt-2 max-h-52 space-y-0.5 overflow-y-auto pr-1">
                        {similar.map((g) => (
                          <li key={g.key}>
                            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-hover">
                              <input
                                type="checkbox"
                                checked={alsoApply.has(g.key)}
                                onChange={(e) => {
                                  setAlsoApply((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(g.key);
                                    else next.delete(g.key);
                                    return next;
                                  });
                                }}
                                className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
                              />
                              <span className="min-w-0 flex-1 truncate text-ink-secondary">
                                {g.title}
                              </span>
                              <span className="tnum shrink-0 text-ink-muted">
                                {g.salesCount > 1 ? `${g.salesCount}x · ` : ''}
                                {formatMoney(g.netProceeds)}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-2 flex gap-3 border-t border-line pt-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setAlsoApply(new Set(similar.map((g) => g.key)))}
                          className="text-accent hover:underline"
                        >
                          Select all
                        </button>
                        {selectedCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setAlsoApply(new Set())}
                            className="text-ink-muted hover:text-ink hover:underline"
                          >
                            Clear
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => submitCost(0)}
                  disabled={pending}
                  title="Record a genuine zero cost — a gift, a freebie, found stock"
                >
                  <Gift className="size-3.5" />
                  {current.isBundle ? 'It was free' : 'Free'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleUnknown}
                  disabled={pending}
                  title="Park it — profit stays overstated, but it stops asking"
                >
                  <HelpCircle className="size-3.5" />
                  I don&apos;t know
                </Button>

                <button
                  type="button"
                  onClick={() => setShowDetail((v) => !v)}
                  className="ml-auto text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  {showDetail ? 'Hide detail' : 'Add purchase detail'}
                </button>
              </div>

              {showDetail ? (
                <div className="mt-3 grid gap-3 rounded-lg border border-line bg-sunken p-3 sm:grid-cols-2">
                  <Field label="Purchase date" htmlFor="purchase-date">
                    <Input
                      id="purchase-date"
                      type="date"
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      disabled={pending}
                    />
                  </Field>
                  <Field label="Bought from" htmlFor="source-name">
                    <Input
                      id="source-name"
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder="Goodwill on 5th, estate sale…"
                      disabled={pending}
                    />
                  </Field>
                </div>
              ) : null}
            </form>

            {isGroup ? (
              <div className="mt-4 border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setShowSales((v) => !v)}
                  className="flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink"
                  aria-expanded={showSales}
                >
                  <ChevronDown
                    className={cn('size-3.5 transition-transform', showSales && 'rotate-180')}
                    aria-hidden
                  />
                  {showSales ? 'Hide' : 'Show'} the {current.salesCount} sales
                </button>

                {showSales ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
                    {current.items
                      .flatMap((item) => item.sales.map((s) => ({ item, sale: s })))
                      .sort((a, b) => a.sale.soldAt.localeCompare(b.sale.soldAt))
                      .map(({ item, sale }) => (
                        <li
                          key={sale.id}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <Link
                            href={`/inventory/${item.itemId}`}
                            className="truncate text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                          >
                            {formatDate(sale.soldAt)}
                            {sale.orderNumber ? ` · ${sale.orderNumber}` : ''}
                          </Link>
                          <span className="tnum shrink-0 text-ink-secondary">
                            {formatMoney(sale.salePrice)}
                          </span>
                        </li>
                      ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-between gap-3 text-xs text-ink-muted">
                <Link
                  href={`/inventory/${current.items[0].itemId}`}
                  className="underline-offset-2 hover:text-ink hover:underline"
                >
                  Open full item
                </Link>
                <span className="hidden items-center gap-1.5 sm:flex">
                  <CornerDownLeft className="size-3" aria-hidden />
                  Enter saves and moves on
                </span>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function Progress({
  done,
  total,
  groupsLeft,
  totalCorrection,
  onUndo,
  grouped,
  onToggleGrouped,
}: {
  done: number;
  total: number;
  groupsLeft: number;
  totalCorrection: number;
  onUndo?: () => void;
  grouped: boolean;
  onToggleGrouped?: () => void;
}) {
  const pct = total === 0 ? 0 : (done / total) * 100;

  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink">
          <span className="tnum font-semibold">{done}</span>
          <span className="text-ink-muted"> of </span>
          <span className="tnum font-semibold">{total}</span>
          <span className="text-ink-muted"> sales costed</span>
          <span className="text-ink-muted">
            {' '}
            · {groupsLeft} {groupsLeft === 1 ? 'question' : 'questions'} left
          </span>
        </p>

        <div className="flex items-center gap-3">
          {totalCorrection !== 0 ? (
            <p className="text-xs text-ink-secondary">
              <span className="tnum font-medium">{formatMoney(totalCorrection)}</span> of
              phantom profit removed
            </p>
          ) : null}
          {onUndo ? (
            <Button size="sm" variant="ghost" onClick={onUndo}>
              <Undo2 className="size-3.5" />
              Undo last
            </Button>
          ) : null}
        </div>
      </div>

      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label="Sales costed"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {onToggleGrouped ? (
        <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
          <input
            type="checkbox"
            checked={grouped}
            onChange={onToggleGrouped}
            className="size-3.5 cursor-pointer accent-[var(--accent)]"
          />
          <Package className="size-3.5" aria-hidden />
          Ask once per product, not once per sale
          <span className="text-ink-muted/70">
            (bundles stay separate — same name can mean different goods)
          </span>
        </label>
      ) : null}
    </div>
  );
}

function Summary({
  history,
  totalCorrection,
  onUndo,
}: {
  history: Answered[];
  totalCorrection: number;
  onUndo?: () => void;
}) {
  const parked = history.filter((a) => a.outcome.kind === 'unknown');
  const costed = history.filter((a) => a.outcome.kind === 'cost');
  const salesCosted = costed.reduce(
    (n, a) => n + a.groups.reduce((m, g) => m + g.salesCount, 0),
    0,
  );

  return (
    <Card className="animate-in">
      <div className="px-6 py-10 text-center">
        <div className="mx-auto grid size-11 place-items-center rounded-full bg-good/10 text-good-text">
          <CheckCircle2 className="size-5" aria-hidden />
        </div>

        <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
          {history.length === 0 ? 'Nothing left to cost' : 'Books are complete'}
        </h2>

        <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
          {costed.length > 0 ? (
            <>
              You costed{' '}
              <strong className="font-semibold text-ink">
                {salesCosted} {salesCosted === 1 ? 'sale' : 'sales'}
              </strong>{' '}
              in {costed.length} {costed.length === 1 ? 'answer' : 'answers'}, taking{' '}
              <strong className="tnum font-semibold text-ink">
                {formatMoney(totalCorrection)}
              </strong>{' '}
              of phantom profit off the books. Every figure in the dashboard now has a real
              cost behind it.
            </>
          ) : (
            'Every imported sale has an answer on file.'
          )}
          {parked.length > 0 ? (
            <>
              {' '}
              {parked.length} {parked.length === 1 ? 'is' : 'are'} parked as unknown — profit
              on {parked.length === 1 ? 'it' : 'those'} still reads high.
            </>
          ) : null}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link href="/sales">
            <Button variant="primary">
              See the corrected sales
              <ArrowRight className="size-4" />
            </Button>
          </Link>
          <Link href="/">
            <Button variant="secondary">Dashboard</Button>
          </Link>
          {onUndo ? (
            <Button variant="ghost" onClick={onUndo}>
              <ArrowLeft className="size-4" />
              Back to the last one
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
