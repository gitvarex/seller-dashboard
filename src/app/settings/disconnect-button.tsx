'use client';

import { useState, useTransition } from 'react';
import { Unlink } from 'lucide-react';
import { Button, Callout } from '@/components/ui';
import { disconnectEbayAccount } from './actions';

export function DisconnectEbayButton() {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <div className="space-y-2">
        {error ? <Callout tone="critical">{error}</Callout> : null}
        <Button variant="danger" onClick={() => setConfirming(true)}>
          <Unlink className="size-4" />
          Disconnect
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-line bg-sunken p-4">
      <p className="text-sm text-ink">
        Disconnect eBay? Your stored tokens are deleted and cross-listing to eBay stops
        working until you reconnect. Listings already live on eBay are unaffected.
      </p>
      <div className="flex gap-2">
        <Button onClick={() => setConfirming(false)} disabled={pending}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await disconnectEbayAccount();
              if (!result.ok) setError(result.error ?? 'Disconnect failed.');
              setConfirming(false);
            })
          }
        >
          {pending ? 'Disconnecting…' : 'Yes, disconnect'}
        </Button>
      </div>
    </div>
  );
}
