'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CornerDownLeft,
  Gift,
  HelpCircle,
  Undo2,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Field, Input, Spinner } from '@/components/ui';
import { MarketplaceTag } from '@/components/status-badges';
import { formatMoney } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { confirmCost, markCostUnknown } from './actions';

/** Serializable mirror of PendingCostItem — dates cross the boundary as ISO. */
export interface QueueItem {
  itemId: string;
  title: string;
  sku: string;
  photoUrl: string | null;
  unitsSold: number;
  netProceeds: number;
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

type Outcome = { kind: 'cost'; unitCost: number } | { kind: 'unknown' };

interface Answered {
  item: QueueItem;
  outcome: Outcome;
  /** Profit this answer took off the books, for the running tally. */
  correction: number;
}

/**
 * One item at a time, answerable from the keyboard.
 *
 * The bet this screen makes: the seller has forty of these to get through, so
 * every extra click is paid forty times. Type a number, press Enter, next card.
 * Everything else — the detail fields, the item link, the parked pile — stays
 * out of that path until it's asked for.
 */
export function CostQueue({ items }: { items: QueueItem[] }) {
  const router = useRouter();

  // Snapshot the list once, on mount.
  //
  // The server query only returns items that still need an answer, so every
  // answer shortens it. Indexing into the live prop would therefore skip the
  // item that slid into the slot just vacated — answer #1 and #2 is never
  // asked. The queue works from the list it started with; anything that
  // arrives later (a fresh import in another tab) is picked up on reload.
  const [queue] = React.useState(items);

  const [index, setIndex] = React.useState(0);
  const [answered, setAnswered] = React.useState<Answered[]>([]);
  const [cost, setCost] = React.useState('');
  const [purchaseDate, setPurchaseDate] = React.useState('');
  const [sourceName, setSourceName] = React.useState('');
  const [showDetail, setShowDetail] = React.useState(false);
  // True while re-answering a card reached by Undo: its figures are already
  // written, so saving again has to overwrite rather than fill a blank.
  const [correcting, setCorrecting] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const current = queue[index];
  const done = index >= queue.length;

  // The queue is the whole job; land focus on the field that does the work.
  React.useEffect(() => {
    if (!done) inputRef.current?.focus();
  }, [index, done]);

  // Refresh once at the end so the banners on the dashboard and sales pages
  // reflect the corrected figures. Doing it per answer would be wasted work,
  // and this component keeps its own state across a refresh, so the summary
  // below survives it.
  React.useEffect(() => {
    if (done) router.refresh();
  }, [done, router]);

  const totalCorrection = answered.reduce((sum, a) => sum + a.correction, 0);

  function resetFields() {
    setCost('');
    setPurchaseDate('');
    setSourceName('');
    setShowDetail(false);
    setError(null);
    setCorrecting(false);
  }

  function advance(item: QueueItem, outcome: Outcome, correction: number) {
    setAnswered((prev) => [...prev, { item, outcome, correction }]);
    setIndex((i) => i + 1);
    resetFields();
  }

  function submitCost(value: number) {
    if (!current) return;
    const item = current;
    setError(null);

    startTransition(async () => {
      const result = await confirmCost({
        itemId: item.itemId,
        unitCost: value,
        ...(purchaseDate ? { purchaseDate } : {}),
        ...(sourceName ? { sourceName } : {}),
        overwrite: correcting,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      advance(item, { kind: 'cost', unitCost: value }, result.profitCorrection);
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
    const item = current;
    setError(null);
    startTransition(async () => {
      const result = await markCostUnknown(item.itemId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      advance(item, { kind: 'unknown' }, 0);
    });
  }

  /**
   * Step back onto the previous card so a mistyped number can be redone.
   *
   * The item was already written, so re-answering has to overwrite the figure
   * this queue itself just set — otherwise the correction would update the
   * item and leave the wrong number on the sale.
   */
  function undo() {
    const last = answered[answered.length - 1];
    if (!last) return;
    setAnswered((prev) => prev.slice(0, -1));
    setIndex((i) => Math.max(0, i - 1));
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

  if (done) {
    return (
      <Summary
        answered={answered}
        totalCorrection={totalCorrection}
        onUndo={answered.length > 0 ? undo : undefined}
      />
    );
  }

  if (!current) return null;

  const typed = Number(cost);
  const validPreview = cost.trim() !== '' && !Number.isNaN(typed) && typed >= 0;
  // What the item's profit becomes once this cost is admitted. The number the
  // seller is really deciding about, so it updates as they type.
  const projectedProfit = validPreview
    ? current.netProceeds - typed * current.unitsSold
    : null;
  const losesMoney = projectedProfit !== null && projectedProfit < 0;

  return (
    <div className="space-y-3">
      <Progress
        done={index}
        total={queue.length}
        totalCorrection={totalCorrection}
        onUndo={answered.length > 0 && !pending ? undo : undefined}
      />

      <Card
        // Keyed so React swaps the card rather than mutating it — the entry
        // animation replays and it reads as a new question, not a changed one.
        key={current.itemId}
        className="animate-in overflow-hidden"
      >
        {/* The photo column only earns its space when there is a photo. Items
            conjured by an import rarely have one, and a full-height grey slab
            beside the question is worse than no column at all. */}
        <div
          className={cn(
            'grid gap-0',
            current.photoUrl && 'sm:grid-cols-[180px_1fr]',
          )}
        >
          {current.photoUrl ? (
            <div className="relative hidden border-r border-line bg-sunken sm:block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={current.photoUrl}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            </div>
          ) : null}

          <div className="min-w-0 p-5">
            <div className="flex flex-wrap items-center gap-2">
              {current.sales[0] ? (
                <MarketplaceTag marketplace={current.sales[0].marketplace} />
              ) : null}
              <span className="text-xs text-ink-muted">·</span>
              <span className="text-xs text-ink-muted">
                sold {formatDate(current.sales[0]?.soldAt)}
              </span>
              {current.unitsSold > 1 ? (
                <Badge tone="neutral">{current.unitsSold} units</Badge>
              ) : null}
            </div>

            <h2 className="mt-2 text-base leading-snug font-semibold tracking-tight text-ink">
              {current.title}
            </h2>

            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">Sold for</dt>
                <dd className="tnum font-medium text-ink">
                  {formatMoney(current.sales.reduce((s, x) => s + x.salePrice, 0))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">After fees &amp; postage</dt>
                <dd className="tnum font-medium text-ink">
                  {formatMoney(current.netProceeds)}
                </dd>
              </div>
              {current.sales.length > 1 ? (
                <div>
                  <dt className="text-xs text-ink-muted">Sales</dt>
                  <dd className="tnum font-medium text-ink">{current.sales.length}</dd>
                </div>
              ) : null}
            </dl>

            <form onSubmit={handleSubmit} className="mt-5">
              <label
                htmlFor="unit-cost"
                className="block text-sm font-medium text-ink"
              >
                What did this cost you{current.unitsSold > 1 ? ', per unit' : ''}?
              </label>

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
                  Save &amp; next
                  <kbd className="ml-1 hidden rounded border border-accent-ink/25 px-1 text-[10px] opacity-80 sm:inline">
                    ↵
                  </kbd>
                </Button>
              </div>

              {/* The consequence of the number, live. */}
              <p id="cost-help" className="mt-2.5 min-h-5 text-xs">
                {projectedProfit !== null ? (
                  <span className={losesMoney ? 'text-critical-text' : 'text-ink-secondary'}>
                    Profit on this becomes{' '}
                    <strong className="tnum font-semibold">
                      {formatMoney(projectedProfit)}
                    </strong>
                    {losesMoney ? ' — this one lost money.' : '.'}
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

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => submitCost(0)}
                  disabled={pending}
                  title="Record a genuine zero cost — a gift, a freebie, found stock"
                >
                  <Gift className="size-3.5" />
                  It was free
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleUnknown}
                  disabled={pending}
                  title="Park this one — profit stays overstated, but it stops asking"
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

            <div className="mt-4 flex items-center justify-between gap-3 text-xs text-ink-muted">
              <Link
                href={`/inventory/${current.itemId}`}
                className="underline-offset-2 hover:text-ink hover:underline"
              >
                Open full item
              </Link>
              <span className="hidden items-center gap-1.5 sm:flex">
                <CornerDownLeft className="size-3" aria-hidden />
                Enter saves and moves on
              </span>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Progress({
  done,
  total,
  totalCorrection,
  onUndo,
}: {
  done: number;
  total: number;
  totalCorrection: number;
  onUndo?: () => void;
}) {
  const pct = total === 0 ? 0 : (done / total) * 100;

  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink">
          <span className="tnum font-semibold">{done + 1}</span>
          <span className="text-ink-muted"> of </span>
          <span className="tnum font-semibold">{total}</span>
        </p>

        <div className="flex items-center gap-3">
          {totalCorrection !== 0 ? (
            <p className="text-xs text-ink-secondary">
              <span className="tnum font-medium">{formatMoney(totalCorrection)}</span> of
              phantom profit removed so far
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
        aria-label="Costs entered"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Summary({
  answered,
  totalCorrection,
  onUndo,
}: {
  answered: Answered[];
  totalCorrection: number;
  onUndo?: () => void;
}) {
  const parked = answered.filter((a) => a.outcome.kind === 'unknown');
  const costed = answered.filter((a) => a.outcome.kind === 'cost');

  return (
    <Card className="animate-in">
      <div className="px-6 py-10 text-center">
        <div className="mx-auto grid size-11 place-items-center rounded-full bg-good/10 text-good-text">
          <CheckCircle2 className="size-5" aria-hidden />
        </div>

        <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
          {answered.length === 0 ? 'Nothing left to cost' : 'Books are complete'}
        </h2>

        <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
          {costed.length > 0 ? (
            <>
              You costed{' '}
              <strong className="font-semibold text-ink">
                {costed.length} {costed.length === 1 ? 'item' : 'items'}
              </strong>
              , which took{' '}
              <strong className="tnum font-semibold text-ink">
                {formatMoney(totalCorrection)}
              </strong>{' '}
              of phantom profit off the books. Every figure in the dashboard now has a
              real cost behind it.
            </>
          ) : (
            'Every imported sale has an answer on file.'
          )}
          {parked.length > 0 ? (
            <>
              {' '}
              {parked.length} {parked.length === 1 ? 'item is' : 'items are'} parked as
              unknown — profit on {parked.length === 1 ? 'it' : 'those'} still reads high.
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
