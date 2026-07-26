'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import Link from 'next/link';
import { CircleAlert, Info, RefreshCw } from 'lucide-react';
import { Button, Callout, Field, Input, Spinner } from '@/components/ui';
import { ImportResultPanel } from './import-result';
import { syncEbayOrders, type EbaySyncState } from './actions';

function SyncButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending || disabled}>
      {pending ? <Spinner /> : <RefreshCw className="size-4" />}
      {pending ? 'Pulling orders from eBay…' : 'Sync eBay orders'}
    </Button>
  );
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

export function EbaySyncPanel({
  connected,
  lastSyncedAt,
}: {
  connected: boolean;
  lastSyncedAt: Date | null;
}) {
  const [state, formAction] = useActionState<EbaySyncState, FormData>(syncEbayOrders, {
    status: 'idle',
  });

  return (
    <div className="space-y-4 p-5">
      {!connected ? (
        <Callout tone="warning" icon={<Info className="size-4" />} title="eBay isn't connected">
          <p>
            Connect your eBay account to pull order history automatically.{' '}
            <Link href="/settings" className="text-accent hover:underline">
              Go to Settings
            </Link>
            .
          </p>
          <p className="mt-1">
            You can still import eBay history from a CSV export below — that works
            without any API access.
          </p>
        </Callout>
      ) : (
        <p className="text-sm text-ink-secondary">
          Pulls completed orders straight from eBay, including the{' '}
          <strong className="font-medium text-ink">actual fees</strong> they charged
          rather than rate estimates.
          {lastSyncedAt ? (
            <>
              {' '}
              Last synced {lastSyncedAt.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
              .
            </>
          ) : null}
        </p>
      )}

      <form action={formAction} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="From" htmlFor="sync-since">
            <Input
              id="sync-since"
              name="since"
              type="date"
              required
              defaultValue={isoDaysAgo(90)}
              disabled={!connected}
            />
          </Field>
          <Field label="To" htmlFor="sync-until" hint="Leave blank for today.">
            <Input id="sync-until" name="until" type="date" disabled={!connected} />
          </Field>
        </div>

        <Callout tone="neutral" icon={<Info className="size-4" />}>
          eBay serves a limited window of order history through this API, and the
          limit has changed over the years — if an older range comes back empty, that
          window is the reason, not a bug. Use the CSV import for anything eBay
          won&apos;t serve.
        </Callout>

        <SyncButton disabled={!connected} />
      </form>

      {state.status === 'error' ? (
        <Callout tone="critical" icon={<CircleAlert className="size-4" />}>
          {state.error}
        </Callout>
      ) : null}

      {state.status === 'done' ? (
        <ImportResultPanel result={state.result} truncated={state.truncated} />
      ) : null}
    </div>
  );
}
