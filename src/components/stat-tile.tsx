import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { formatPercent } from '@/lib/money';
import { cn } from '@/lib/utils';

/**
 * Stat tile: label (sentence case) · value · optional delta vs a named period.
 *
 * The value keeps proportional figures — tabular-nums makes a large standalone
 * number look loose. Only columns of figures get `.tnum`.
 */
export function StatTile({
  label,
  value,
  delta,
  deltaLabel,
  hint,
  /** False when a rise is bad — holding cost, days to sell, aging stock. */
  upIsGood = true,
  className,
}: {
  label: string;
  value: string;
  delta?: number | null;
  deltaLabel?: string;
  hint?: string;
  upIsGood?: boolean;
  className?: string;
}) {
  const showDelta = delta != null && Number.isFinite(delta);
  const rising = showDelta && delta > 0;
  const flat = showDelta && Math.abs(delta) < 0.0005;
  const good = rising === upIsGood;

  return (
    <div className={cn('rounded-xl border border-line bg-surface p-4 shadow-card', className)}>
      <p className="text-xs text-ink-secondary">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">{value}</p>

      {showDelta && !flat ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          {/* Direction is carried by the arrow as well as the color, so the
              signal survives for a colorblind reader. */}
          {rising ? (
            <ArrowUpRight
              className={cn('size-3.5', good ? 'text-good-text' : 'text-critical-text')}
              aria-hidden
            />
          ) : (
            <ArrowDownRight
              className={cn('size-3.5', good ? 'text-good-text' : 'text-critical-text')}
              aria-hidden
            />
          )}
          <span
            className={cn(
              'text-xs font-medium tnum',
              good ? 'text-good-text' : 'text-critical-text',
            )}
          >
            {formatPercent(Math.abs(delta), 0)}
          </span>
          {deltaLabel ? <span className="text-xs text-ink-muted">{deltaLabel}</span> : null}
        </div>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>
      ) : flat && deltaLabel ? (
        <p className="mt-1.5 text-xs text-ink-muted">No change {deltaLabel}</p>
      ) : null}
    </div>
  );
}
