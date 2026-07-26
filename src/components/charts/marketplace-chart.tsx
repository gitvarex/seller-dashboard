import type { MarketplaceSlice } from '@/lib/metrics';
import { formatMoney, formatPercent } from '@/lib/money';
import { MARKETPLACE_SERIES_COLOR } from '@/lib/marketplace-colors';

/**
 * Profit by marketplace — a magnitude comparison across a handful of named
 * categories, which is a bar chart's job.
 *
 * Built from plain elements rather than a charting library: horizontal bars
 * with direct labels are mostly layout, and this way the 24px cap, the 2px
 * surface gap, and the "label outside when it doesn't fit" rule are exact.
 *
 * Every bar is direct-labeled. That's the relief rule in action — three of the
 * series slots sit under 3:1 against the light surface, so the value must be
 * readable without relying on the fill.
 */
export function MarketplaceChart({ data }: { data: MarketplaceSlice[] }) {
  if (data.length === 0) {
    return (
      <div className="grid h-[220px] place-items-center px-6 text-center">
        <p className="text-sm text-ink-muted">
          No sales yet. Once you log one, profit by marketplace shows here.
        </p>
      </div>
    );
  }

  // Scale against the largest magnitude so a loss-making marketplace still
  // renders proportionally.
  const max = Math.max(...data.map((d) => Math.abs(d.profit)), 1);
  const totalProfit = data.reduce((a, d) => a + d.profit, 0);

  return (
    <div className="space-y-3 px-5 py-4">
      {data.map((slice) => {
        const width = (Math.abs(slice.profit) / max) * 100;
        const negative = slice.profit < 0;
        const share = totalProfit > 0 ? slice.profit / totalProfit : null;

        return (
          <div key={slice.marketplace}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-[3px]"
                  style={{ background: MARKETPLACE_SERIES_COLOR[slice.marketplace] }}
                />
                <span className="truncate text-xs text-ink-secondary">{slice.label}</span>
              </div>
              {/* Direct label — value at the tip, in text ink, never the series hue. */}
              <span className="shrink-0 text-xs font-medium text-ink tnum">
                {formatMoney(slice.profit)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunken">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(width, 1.5)}%`,
                    background: negative
                      ? 'var(--critical)'
                      : MARKETPLACE_SERIES_COLOR[slice.marketplace],
                  }}
                />
              </div>
              <span className="w-24 shrink-0 text-right text-[11px] text-ink-muted tnum">
                {slice.units} {slice.units === 1 ? 'sale' : 'sales'}
                {share !== null ? ` · ${formatPercent(share, 0)}` : ''}
              </span>
            </div>
          </div>
        );
      })}

      <table className="sr-only">
        <caption>Profit by marketplace</caption>
        <thead>
          <tr>
            <th>Marketplace</th>
            <th>Revenue</th>
            <th>Profit</th>
            <th>Units</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.marketplace}>
              <td>{d.label}</td>
              <td>{formatMoney(d.revenue)}</td>
              <td>{formatMoney(d.profit)}</td>
              <td>{d.units}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
