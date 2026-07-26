'use client';

import { useState, useTransition } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { Badge, Button, Callout, Field, Input, Spinner } from '@/components/ui';
import type { Marketplace } from '@/lib/enums';
import { MARKETPLACE_SERIES_COLOR } from '@/lib/marketplace-colors';
import { formatMoney, projectProfit } from '@/lib/money';
import { crossListItem } from '../actions';

export interface AdapterInfo {
  marketplace: Marketplace;
  label: string;
  kind: 'api' | 'export';
  ready: boolean;
  reason?: string;
  explanation: string;
}

interface Outcome {
  marketplace: string;
  label: string;
  kind: 'api' | 'export';
  success: boolean;
  message: string;
  url: string | null;
}

export function CrossListPanel({
  itemId,
  adapters,
  defaultPrice,
  costBasis,
  existing,
}: {
  itemId: string;
  adapters: AdapterInfo[];
  defaultPrice: number;
  costBasis: number;
  existing: Record<string, string>;
}) {
  const [selected, setSelected] = useState<Set<Marketplace>>(new Set());
  const [price, setPrice] = useState(defaultPrice > 0 ? String(defaultPrice) : '');
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const numericPrice = Number(price) || 0;

  function toggle(m: Marketplace) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  }

  function submit() {
    setError(null);
    setOutcomes(null);

    if (selected.size === 0) {
      setError('Pick at least one marketplace.');
      return;
    }
    if (numericPrice <= 0) {
      setError('Set a price above zero.');
      return;
    }

    startTransition(async () => {
      const result = await crossListItem({
        itemId,
        marketplaces: [...selected],
        price: numericPrice,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOutcomes(result.outcomes);
      setSelected(new Set());
    });
  }

  return (
    <div className="space-y-4 p-5">
      <Field
        label="List price"
        htmlFor="crosslist-price"
        hint={
          numericPrice > 0
            ? `About ${formatMoney(
                projectProfit('EBAY', numericPrice, costBasis).profit,
              )} profit after eBay's standard fees.`
            : 'Same price everywhere. Adjust per-marketplace afterwards if you want.'
        }
      >
        <Input
          id="crosslist-price"
          type="number"
          step="0.01"
          min="0"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="max-w-40 tnum"
        />
      </Field>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs font-medium text-ink-secondary">
          Where to list it
        </legend>

        {adapters.map((a) => {
          const isSelected = selected.has(a.marketplace);
          const alreadyThere = existing[a.marketplace];

          return (
            <label
              key={a.marketplace}
              className={[
                'flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors',
                isSelected ? 'border-accent bg-accent-wash' : 'border-line hover:bg-hover',
                !a.ready ? 'opacity-70' : '',
              ].join(' ')}
            >
              <input
                type="checkbox"
                checked={isSelected}
                disabled={!a.ready}
                onChange={() => toggle(a.marketplace)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: MARKETPLACE_SERIES_COLOR[a.marketplace] }}
                  />
                  <span className="text-sm font-medium text-ink">{a.label}</span>

                  {a.kind === 'api' ? (
                    <Badge tone="accent">Publishes live</Badge>
                  ) : (
                    <Badge tone="neutral">Copy &amp; paste</Badge>
                  )}

                  {alreadyThere ? (
                    <Badge tone={alreadyThere === 'ERROR' ? 'critical' : 'muted'}>
                      {alreadyThere === 'ACTIVE'
                        ? 'already live'
                        : alreadyThere.toLowerCase()}
                    </Badge>
                  ) : null}
                </div>

                <p className="mt-1 text-xs text-ink-muted">{a.explanation}</p>

                {!a.ready && a.reason ? (
                  <p className="mt-1 flex items-center gap-1 text-xs text-critical-text">
                    <TriangleAlert className="size-3 shrink-0" aria-hidden />
                    {a.reason}
                  </p>
                ) : null}
              </div>
            </label>
          );
        })}
      </fieldset>

      {error ? <Callout tone="critical">{error}</Callout> : null}

      <Button
        variant="primary"
        onClick={submit}
        disabled={pending || selected.size === 0}
        className="w-full sm:w-auto"
      >
        {pending ? <Spinner /> : <Send className="size-4" />}
        {pending
          ? 'Publishing…'
          : `Cross-list to ${selected.size || 'selected'} ${
              selected.size === 1 ? 'marketplace' : 'marketplaces'
            }`}
      </Button>

      {outcomes ? (
        <div className="space-y-2">
          {outcomes.map((o) => (
            <div
              key={o.marketplace}
              className={[
                'flex gap-3 rounded-lg border px-4 py-3 text-sm',
                o.success ? 'border-line bg-sunken' : 'border-critical/25 bg-critical/8',
              ].join(' ')}
            >
              {o.success ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
              ) : (
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-critical" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{o.label}</p>
                <p className="mt-0.5 text-ink-secondary">{o.message}</p>
                {o.url ? (
                  <a
                    href={o.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                  >
                    View listing
                    <ExternalLink className="size-3" />
                  </a>
                ) : null}
              </div>
            </div>
          ))}

          {outcomes.some((o) => o.kind === 'export' && o.success) ? (
            <Callout tone="accent" icon={<Info className="size-4" />}>
              The copy-and-paste packets are on the Listings tab below, ready to copy.
            </Callout>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/** Renders an export packet with per-field copy buttons. */
export function ExportPacketView({
  packet,
  label,
}: {
  packet: Record<string, unknown>;
  label: string;
}) {
  const title = String(packet.title ?? '');
  const description = String(packet.description ?? '');
  const fields = (packet.fields ?? {}) as Record<string, string>;
  const tags = Array.isArray(packet.tags) ? (packet.tags as string[]) : [];

  return (
    <div className="space-y-3">
      <CopyRow label="Title" value={title} />
      <CopyRow label="Description" value={description} multiline />
      <div className="grid grid-cols-2 gap-3">
        <CopyRow label="Price" value={String(packet.price ?? '')} />
        <CopyRow label="Condition" value={String(packet.condition ?? '')} />
      </div>

      {Object.keys(fields).length > 0 ? (
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-secondary">
            {label} fields
          </p>
          <dl className="rounded-lg border border-line">
            {Object.entries(fields).map(([k, v], i) => (
              <div
                key={k}
                className={`flex gap-3 px-3 py-1.5 text-xs ${i > 0 ? 'border-t border-line' : ''}`}
              >
                <dt className="w-1/3 shrink-0 text-ink-muted">{k}</dt>
                <dd className="min-w-0 flex-1 break-words text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {tags.length > 0 ? <CopyRow label="Tags" value={tags.join(' ')} /> : null}
    </div>
  );
}

function CopyRow({
  label,
  value,
  multiline,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-secondary">{label}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink"
        >
          {copied ? (
            <>
              <CheckCircle2 className="size-3" /> Copied
            </>
          ) : (
            <>
              <Copy className="size-3" /> Copy
            </>
          )}
        </button>
      </div>
      <div
        className={[
          'rounded-lg border border-line bg-sunken px-3 py-2 text-sm text-ink',
          multiline ? 'max-h-48 overflow-y-auto whitespace-pre-wrap' : 'truncate',
        ].join(' ')}
      >
        {value || <span className="text-ink-muted">—</span>}
      </div>
    </div>
  );
}
