import { CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { Badge, Callout } from '@/components/ui';
import type { ImportResult } from '@/lib/sync/types';

/** Shared results panel for both the API sync and the CSV import. */
export function ImportResultPanel({
  result,
  rejected,
  dryRun,
  truncated,
}: {
  result: ImportResult;
  rejected?: { row: number; reason: string }[];
  dryRun?: boolean;
  truncated?: boolean;
}) {
  const nothingHappened = result.imported === 0 && result.updated === 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {dryRun ? (
          <Badge tone="accent">
            <Info className="size-3" />
            Preview — nothing saved yet
          </Badge>
        ) : nothingHappened ? (
          <Badge tone="neutral">No changes</Badge>
        ) : (
          <Badge tone="good">
            <CheckCircle2 className="size-3" />
            Import complete
          </Badge>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={dryRun ? 'Would import' : 'New sales'} value={result.imported} />
        <Stat
          label={dryRun ? 'Would update' : 'Updated'}
          value={result.updated}
          hint={result.updated > 0 ? 'already imported' : undefined}
        />
        <Stat label="Rows read" value={result.ordersSeen} />
        <Stat
          label={result.failed > 0 ? 'Failed' : 'Skipped'}
          value={result.failed > 0 ? result.failed : result.skipped}
          bad={result.failed > 0}
        />
      </dl>

      {result.updated > 0 && !dryRun ? (
        <Callout tone="neutral" icon={<Info className="size-4" />}>
          {result.updated} {result.updated === 1 ? 'sale was' : 'sales were'} already in your
          records and had their figures refreshed rather than duplicated. Re-syncing an
          overlapping period is safe, and worth doing once a marketplace finalizes its fees.
        </Callout>
      ) : null}

      {truncated ? (
        <Callout tone="warning" icon={<TriangleAlert className="size-4" />}>
          Hit the per-sync cap. Narrow the date range and run it again to get the rest.
        </Callout>
      ) : null}

      {result.warnings.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-medium text-ink-secondary">
            Worth reading ({result.warnings.length})
          </p>
          <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-line bg-sunken p-3">
            {result.warnings.map((w, i) => (
              <li key={i} className="flex gap-2 text-xs">
                <TriangleAlert
                  className="mt-px size-3 shrink-0 text-warning"
                  aria-hidden
                />
                <span className="text-ink-secondary">
                  <span className="font-medium text-ink">{w.order}</span> — {w.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {rejected && rejected.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-medium text-ink-secondary">
            Rows skipped ({rejected.length})
          </p>
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line bg-sunken p-3">
            {rejected.slice(0, 50).map((r, i) => (
              <li key={i} className="text-xs text-ink-secondary">
                <span className="font-medium text-ink">Row {r.row}</span> — {r.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  bad,
}: {
  label: string;
  value: number;
  hint?: string;
  bad?: boolean;
}) {
  return (
    <div className="rounded-lg border border-line bg-sunken p-3">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd
        className={`mt-0.5 text-xl font-semibold tracking-tight ${
          bad && value > 0 ? 'text-critical-text' : 'text-ink'
        }`}
      >
        {value}
      </dd>
      {hint ? <p className="text-[11px] text-ink-muted">{hint}</p> : null}
    </div>
  );
}
