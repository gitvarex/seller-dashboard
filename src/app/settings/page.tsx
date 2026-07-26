import Link from 'next/link';
import {
  CheckCircle2,
  CircleAlert,
  Info,
  KeyRound,
  Link2,
  TriangleAlert,
} from 'lucide-react';
import { prisma } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { isAiConfigured, aiModelName } from '@/lib/ai/gemini';
import { ebayEnv, isEbayConfigured } from '@/lib/ebay/config';
import { adapterReadiness } from '@/lib/marketplaces';
import { Badge, Button, Callout, Card, CardHeader, PageHeader } from '@/components/ui';
import { relativeTime } from '@/lib/utils';
import { MARKETPLACE_SERIES_COLOR } from '@/lib/marketplace-colors';
import { SettingsForm } from './settings-form';
import { DisconnectEbayButton } from './disconnect-button';

export const dynamic = 'force-dynamic';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ebay_connected?: string; ebay_error?: string }>;
}) {
  const params = await searchParams;

  const [settings, ebayConnection, adapters] = await Promise.all([
    getSettings(),
    prisma.marketplaceConnection.findUnique({ where: { marketplace: 'EBAY' } }),
    adapterReadiness(),
  ]);

  const aiReady = isAiConfigured();
  const ebayKeysReady = isEbayConfigured();
  const ebayConnected = ebayConnection?.status === 'CONNECTED';

  return (
    <div className="animate-in mx-auto max-w-4xl">
      <PageHeader
        title="Settings"
        subtitle="Credentials, marketplace connections, and listing defaults."
      />

      {params.ebay_connected ? (
        <div className="mb-3">
          <Callout tone="accent" icon={<CheckCircle2 className="size-4" />}>
            eBay account connected.
          </Callout>
        </div>
      ) : null}
      {params.ebay_error ? (
        <div className="mb-3">
          <Callout tone="critical" icon={<CircleAlert className="size-4" />} title="eBay connection failed">
            {params.ebay_error}
          </Callout>
        </div>
      ) : null}

      <div className="space-y-3">
        {/* ----------------------------- API keys ---------------------------- */}
        <Card>
          <CardHeader
            title="API keys"
            subtitle="Set in .env, not here — secrets don't belong in a database you might back up."
          />
          <div className="divide-y divide-line">
            <KeyRow
              name="Gemini"
              envVar="GEMINI_API_KEY"
              configured={aiReady}
              detail={aiReady ? `Using ${aiModelName()}` : undefined}
              purpose="Writes listing titles, descriptions, and item specifics from your photos."
              helpUrl="https://aistudio.google.com/apikey"
            />
            <KeyRow
              name="eBay"
              envVar="EBAY_CLIENT_ID / EBAY_CLIENT_SECRET"
              configured={ebayKeysReady}
              detail={ebayKeysReady ? `${ebayEnv()} environment` : undefined}
              purpose="Comp research and real listing publication."
              helpUrl="https://developer.ebay.com/my/keys"
            />
          </div>
        </Card>

        {/* --------------------------- eBay account -------------------------- */}
        <Card>
          <CardHeader
            title="eBay account"
            subtitle="Publishing listings needs your permission, separately from the API keys."
          />
          <div className="space-y-4 p-5">
            {!ebayKeysReady ? (
              <Callout tone="warning" icon={<Info className="size-4" />}>
                Add your eBay app keys to <code className="text-xs">.env</code> first.
              </Callout>
            ) : ebayConnected ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="good">
                    <CheckCircle2 className="size-3" />
                    Connected
                  </Badge>
                  <Badge tone="neutral">{ebayConnection.environment}</Badge>
                  {ebayConnection.expiresAt ? (
                    <span className="text-xs text-ink-muted">
                      Access token refreshes {relativeTime(ebayConnection.expiresAt)}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-ink-secondary">
                  Tokens are encrypted at rest with your{' '}
                  <code className="text-xs">APP_SECRET</code>. Rotating that secret
                  invalidates them and you&apos;ll need to reconnect.
                </p>
                <DisconnectEbayButton />
              </>
            ) : (
              <>
                {ebayConnection?.lastError ? (
                  <Callout tone="critical" icon={<TriangleAlert className="size-4" />}>
                    {ebayConnection.lastError}
                  </Callout>
                ) : null}
                <p className="text-sm text-ink-secondary">
                  You&apos;ll be sent to eBay to approve access, then returned here. Make
                  sure <code className="text-xs">EBAY_REDIRECT_URI</code> matches the RuName
                  on your eBay app, or the redirect will fail.
                </p>
                <Link href="/api/ebay/connect">
                  <Button variant="primary">
                    <Link2 className="size-4" />
                    Connect eBay account
                  </Button>
                </Link>
              </>
            )}
          </div>
        </Card>

        {/* -------------------------- Marketplaces --------------------------- */}
        <Card>
          <CardHeader
            title="Marketplaces"
            subtitle="What this app can and cannot do on each channel."
          />
          <div className="divide-y divide-line">
            {adapters.map((a) => (
              <div key={a.marketplace} className="flex gap-3 p-5">
                <span
                  aria-hidden
                  className="mt-1.5 size-2.5 shrink-0 rounded-full"
                  style={{ background: MARKETPLACE_SERIES_COLOR[a.marketplace] }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{a.label}</span>
                    {a.kind === 'api' ? (
                      <Badge tone="accent">API — publishes live</Badge>
                    ) : (
                      <Badge tone="neutral">Export — copy &amp; paste</Badge>
                    )}
                    {a.ready ? (
                      <Badge tone="good">Ready</Badge>
                    ) : (
                      <Badge tone="warning">Setup needed</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-ink-secondary">{a.explanation}</p>
                  {!a.ready && a.reason ? (
                    <p className="mt-1 text-xs text-critical-text">{a.reason}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* --------------------------- eBay defaults ------------------------- */}
        <Card>
          <CardHeader
            title="eBay listing defaults"
            subtitle="eBay rejects an offer without these. Find them in your eBay account under Business policies."
          />
          <SettingsForm values={settings} />
        </Card>
      </div>
    </div>
  );
}

function KeyRow({
  name,
  envVar,
  configured,
  detail,
  purpose,
  helpUrl,
}: {
  name: string;
  envVar: string;
  configured: boolean;
  detail?: string;
  purpose: string;
  helpUrl: string;
}) {
  return (
    <div className="flex gap-3 p-5">
      <KeyRound className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ink">{name}</span>
          {configured ? (
            <Badge tone="good">
              <CheckCircle2 className="size-3" />
              Configured
            </Badge>
          ) : (
            <Badge tone="warning">Not set</Badge>
          )}
          {detail ? <span className="text-xs text-ink-muted">{detail}</span> : null}
        </div>
        <p className="mt-1 text-sm text-ink-secondary">{purpose}</p>
        <p className="mt-1 text-xs text-ink-muted">
          <code>{envVar}</code> ·{' '}
          <a
            href={helpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent hover:underline"
          >
            get a key
          </a>
        </p>
      </div>
    </div>
  );
}
