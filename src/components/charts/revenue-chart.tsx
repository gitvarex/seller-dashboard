'use client';

import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TimePoint } from '@/lib/metrics';
import { formatAxisMoney, formatMoney } from '@/lib/money';
import { Swatch } from '@/components/ui';

/**
 * Revenue and profit over time.
 *
 * Two series, same unit (dollars), so they share one axis — never a second
 * y-scale. Legend is always present; the end values are direct-labeled in the
 * legend row rather than on the plot, where the two lines converge often
 * enough that end-labels would collide.
 */

const SERIES = [
  { key: 'revenue' as const, label: 'Revenue', color: 'var(--series-1)' },
  { key: 'profit' as const, label: 'Profit', color: 'var(--series-2)' },
];

export function RevenueChart({ data }: { data: TimePoint[] }) {
  const [showTable, setShowTable] = useState(false);

  const latest = data.at(-1);
  const totals = {
    revenue: data.reduce((a, d) => a + d.revenue, 0),
    profit: data.reduce((a, d) => a + d.profit, 0),
  };

  if (data.every((d) => d.revenue === 0 && d.profit === 0)) {
    return (
      <div className="grid h-[280px] place-items-center px-6 text-center">
        <p className="text-sm text-ink-muted">
          No sales recorded in this period yet. Log a sale and it will show up here.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Legend — always present for two or more series. Identity comes from the
          swatch beside the text, never from coloring the text itself. */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-1 pt-4">
        <div className="flex flex-wrap gap-4">
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-baseline gap-2">
              <Swatch color={s.color} className="translate-y-[-1px]" />
              <span className="text-xs text-ink-secondary">{s.label}</span>
              <span className="text-xs font-medium text-ink">
                {formatMoney(totals[s.key])}
              </span>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
        >
          {showTable ? 'Show chart' : 'Show table'}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-[280px] overflow-y-auto px-5 pb-4">
          <table className="w-full text-sm tnum">
            <thead className="sticky top-0 bg-surface">
              <tr>
                <th className="border-b border-line py-2 text-left text-xs font-medium text-ink-muted">
                  Period
                </th>
                <th className="border-b border-line py-2 text-right text-xs font-medium text-ink-muted">
                  Revenue
                </th>
                <th className="border-b border-line py-2 text-right text-xs font-medium text-ink-muted">
                  Profit
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date}>
                  <td className="border-b border-line py-1.5 text-ink-secondary">{d.label}</td>
                  <td className="border-b border-line py-1.5 text-right">
                    {formatMoney(d.revenue)}
                  </td>
                  <td className="border-b border-line py-1.5 text-right">
                    {formatMoney(d.profit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-[280px] w-full px-2 pb-3">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 20, left: 4, bottom: 4 }}>
              <CartesianGrid
                stroke="var(--grid)"
                strokeWidth={1}
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--ink-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--axis)' }}
                minTickGap={24}
              />
              <YAxis
                tick={{ fill: 'var(--ink-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(v: number) => formatAxisMoney(v)}
              />
              <Tooltip
                cursor={{ stroke: 'var(--axis)', strokeWidth: 1 }}
                content={<ChartTooltip />}
              />
              {SERIES.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  dot={false}
                  // 8px marker with a 2px surface ring so it stays legible
                  // where the two lines cross.
                  activeDot={{
                    r: 4,
                    strokeWidth: 2,
                    stroke: 'var(--surface)',
                    fill: s.color,
                  }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {latest ? (
        <p className="sr-only">
          Latest period {latest.label}: revenue {formatMoney(latest.revenue)}, profit{' '}
          {formatMoney(latest.profit)}.
        </p>
      ) : null}
    </div>
  );
}

interface TooltipPayload {
  name?: string;
  value?: number;
  dataKey?: string | number;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-line bg-surface-raised px-3 py-2 shadow-float">
      <p className="mb-1.5 text-xs font-medium text-ink">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={String(entry.dataKey)} className="flex items-center gap-2 text-xs">
            <Swatch color={entry.color ?? 'var(--ink-muted)'} />
            <span className="text-ink-secondary">{entry.name}</span>
            <span className="ml-auto pl-3 font-medium text-ink tnum">
              {formatMoney(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
