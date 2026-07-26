'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  CircleAlert,
  Info,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
} from '@/components/ui';
import { PhotoDropzone, type UploadedPhoto } from '@/components/photo-dropzone';
import { CONDITION_LABELS, CONDITION_VALUES, type Condition } from '@/lib/enums';
import { breakEvenPrice, formatMoney, formatPercent, projectProfit } from '@/lib/money';
import type { ListingDraft } from '@/lib/ai/schema';
import type { ResearchResult } from '@/lib/research/types';
import { createItem } from '../actions';

/**
 * The intake flow: photos → AI draft → comps → price → save.
 *
 * Each stage is optional and reversible. The AI draft lands in ordinary
 * editable fields rather than a locked preview, because the seller is the one
 * who has the item in their hands and the model does not.
 */

interface FormState {
  title: string;
  description: string;
  brand: string;
  category: string;
  condition: Condition;
  conditionNotes: string;
  keywords: string[];
  itemSpecifics: [string, string][];
  costBasis: string;
  purchaseDate: string;
  sourceName: string;
  quantity: string;
  location: string;
  listPrice: string;
  weightOz: string;
  sku: string;
  notes: string;
}

const EMPTY: FormState = {
  title: '',
  description: '',
  brand: '',
  category: '',
  condition: 'USED_GOOD',
  conditionNotes: '',
  keywords: [],
  itemSpecifics: [],
  costBasis: '',
  purchaseDate: new Date().toISOString().slice(0, 10),
  sourceName: '',
  quantity: '1',
  location: '',
  listPrice: '',
  weightOz: '',
  sku: '',
  notes: '',
};

export function NewItemFlow({ aiConfigured, researchConfigured }: {
  aiConfigured: boolean;
  researchConfigured: boolean;
}) {
  const router = useRouter();

  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sellerNotes, setSellerNotes] = useState('');
  const [form, setForm] = useState<FormState>(EMPTY);

  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ListingDraft | null>(null);

  const [researching, setResearching] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [research, setResearch] = useState<ResearchResult | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  /* ----------------------------- AI generation ---------------------------- */

  async function generate() {
    if (photos.length === 0) {
      setAiError('Add at least one photo first.');
      return;
    }

    setGenerating(true);
    setAiError(null);

    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photoUrls: photos.slice(0, 8).map((p) => p.url),
          notes: sellerNotes || undefined,
          categoryHint: form.category || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setAiError(json.error ?? 'Listing generation failed.');
        return;
      }

      const d = json.draft as ListingDraft;
      setDraft(d);
      setSearchQuery(d.searchQuery);
      setForm((f) => ({
        ...f,
        title: d.title,
        description: d.description,
        brand: d.brand ?? '',
        category: d.category,
        condition: d.condition,
        conditionNotes: d.conditionNotes,
        keywords: d.keywords,
        itemSpecifics: d.itemSpecifics.map((s) => [s.name, s.value] as [string, string]),
        weightOz: d.estimatedWeightOz ? String(Math.round(d.estimatedWeightOz)) : f.weightOz,
      }));
    } catch {
      setAiError('Could not reach the server.');
    } finally {
      setGenerating(false);
    }
  }

  /* ------------------------------- Research ------------------------------- */

  async function runResearch() {
    const query = searchQuery.trim() || form.title.trim();
    if (query.length < 2) {
      setResearchError('Enter something to search for.');
      return;
    }

    setResearching(true);
    setResearchError(null);

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, condition: form.condition }),
      });
      const json = await res.json();

      if (!res.ok) {
        setResearchError(json.error ?? 'Comp research failed.');
        return;
      }

      const result = json.result as ResearchResult;
      setResearch(result);

      // Seed the price from the comps, but only when the seller hasn't
      // already typed one — never overwrite their judgement.
      const basis = result.soldAvailable && result.sold.count > 0 ? result.sold : result.active;
      if (!form.listPrice && basis.median) {
        set('listPrice', String(basis.median));
      }
    } catch {
      setResearchError('Could not reach the server.');
    } finally {
      setResearching(false);
    }
  }

  /* --------------------------------- Save --------------------------------- */

  function save() {
    setSaveError(null);
    startSaving(async () => {
      const result = await createItem({
        sku: form.sku || undefined,
        title: form.title,
        description: form.description,
        brand: form.brand || null,
        category: form.category || null,
        condition: form.condition,
        conditionNotes: form.conditionNotes || null,
        costBasis: Number(form.costBasis) || 0,
        purchaseDate: form.purchaseDate || null,
        sourceName: form.sourceName || null,
        quantity: Number(form.quantity) || 1,
        location: form.location || null,
        listPrice: form.listPrice ? Number(form.listPrice) : null,
        weightOz: form.weightOz ? Number(form.weightOz) : null,
        notes: form.notes || null,
        keywords: form.keywords,
        itemSpecifics: Object.fromEntries(form.itemSpecifics.filter(([k]) => k.trim())),
        aiModel: draft ? 'gemini' : null,
        photos: photos.map((p) => ({
          url: p.url,
          filename: p.filename,
          mimeType: p.mimeType,
          width: p.width ?? null,
          height: p.height ?? null,
          bytes: p.bytes ?? null,
        })),
      });

      if (!result.ok) {
        setSaveError(result.error);
        return;
      }
      router.push(`/inventory/${result.id}`);
    });
  }

  /* ------------------------------- Derived -------------------------------- */

  const price = Number(form.listPrice) || 0;
  const cost = Number(form.costBasis) || 0;

  const projection = useMemo(
    () => (price > 0 ? projectProfit('EBAY', price, cost) : null),
    [price, cost],
  );
  const breakEven = useMemo(() => breakEvenPrice('EBAY', cost), [cost]);

  const titleLength = form.title.length;
  const canSave = form.title.trim().length > 0 && !saving;

  return (
    <div className="space-y-3">
      {/* ------------------------------ Photos ------------------------------ */}
      <Card>
        <CardHeader
          title="1 · Photos"
          subtitle="Shoot the label, any flaws, and the item from a few angles."
        />
        <div className="p-5">
          {uploadError ? (
            <div className="mb-3">
              <Callout tone="warning" icon={<CircleAlert className="size-4" />}>
                {uploadError}
              </Callout>
            </div>
          ) : null}
          <PhotoDropzone photos={photos} onChange={setPhotos} onError={setUploadError} />
        </div>
      </Card>

      {/* ---------------------------- AI generate --------------------------- */}
      <Card>
        <CardHeader
          title="2 · Generate the listing"
          subtitle="Gemini reads the photos and drafts the copy. Everything stays editable."
        />
        <div className="space-y-4 p-5">
          <Field
            label="What do you already know?"
            htmlFor="seller-notes"
            hint="Tested working, size on the tag, a flaw the camera missed. The model treats these as facts it may state; without them it only describes what it can see."
          >
            <Textarea
              id="seller-notes"
              rows={3}
              value={sellerNotes}
              onChange={(e) => setSellerNotes(e.target.value)}
              placeholder="Tested — powers on and holds a charge. Size L on the interior tag. Small scuff on the back near the hinge."
            />
          </Field>

          {!aiConfigured ? (
            <Callout tone="warning" icon={<Info className="size-4" />} title="Gemini isn't configured">
              Add <code className="text-xs">GEMINI_API_KEY</code> to your{' '}
              <code className="text-xs">.env</code> and restart the dev server. You can still
              fill everything in by hand below.
            </Callout>
          ) : null}

          {aiError ? (
            <Callout tone="critical" icon={<CircleAlert className="size-4" />}>
              {aiError}
            </Callout>
          ) : null}

          <Button
            variant="primary"
            onClick={generate}
            disabled={generating || photos.length === 0 || !aiConfigured}
          >
            {generating ? <Spinner /> : <Sparkles className="size-4" />}
            {generating ? 'Reading the photos…' : 'Generate listing'}
          </Button>

          {draft ? (
            <div className="space-y-3 rounded-lg border border-line bg-sunken p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={draft.confidence === 'HIGH' ? 'good' : draft.confidence === 'LOW' ? 'warning' : 'neutral'}>
                  <BadgeCheck className="size-3" />
                  {draft.confidence.toLowerCase()} confidence
                </Badge>
                {draft.productName ? (
                  <span className="text-xs text-ink-secondary">
                    Identified as: {draft.productName}
                  </span>
                ) : null}
              </div>

              {draft.uncertainties.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-ink">Check these in hand</p>
                  <ul className="space-y-1">
                    {draft.uncertainties.map((u, i) => (
                      <li key={i} className="flex gap-2 text-xs text-ink-secondary">
                        <span aria-hidden className="text-warning">
                          •
                        </span>
                        {u}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {draft.estimatedValueLow != null && draft.estimatedValueHigh != null ? (
                <p className="text-xs text-ink-muted">
                  Rough guess before comps: {formatMoney(draft.estimatedValueLow)} –{' '}
                  {formatMoney(draft.estimatedValueHigh)}. Run the research below for real
                  numbers.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </Card>

      {/* ------------------------------ Details ----------------------------- */}
      <Card>
        <CardHeader title="3 · Listing details" subtitle="Edit anything. You have the item; the model doesn't." />
        <div className="space-y-4 p-5">
          <Field
            label="Title"
            htmlFor="title"
            hint={`${titleLength}/80 characters — eBay cuts off at 80, and unused characters are wasted search surface.`}
            error={titleLength > 80 ? 'Too long for eBay. Trim it to 80.' : undefined}
          >
            <Input
              id="title"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              maxLength={120}
              placeholder="Brand Model Key-Attributes Item-Type"
            />
          </Field>

          <Field label="Description" htmlFor="description">
            <Textarea
              id="description"
              rows={8}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="What it is, what condition it's in, what's included."
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Brand" htmlFor="brand">
              <Input id="brand" value={form.brand} onChange={(e) => set('brand', e.target.value)} />
            </Field>
            <Field label="Category" htmlFor="category">
              <Input
                id="category"
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
              />
            </Field>
            <Field label="Condition" htmlFor="condition">
              <Select
                id="condition"
                value={form.condition}
                onChange={(e) => set('condition', e.target.value as Condition)}
              >
                {CONDITION_VALUES.map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Condition notes" htmlFor="condition-notes" hint="Every flaw you disclose is a return you don't get.">
            <Textarea
              id="condition-notes"
              rows={2}
              value={form.conditionNotes}
              onChange={(e) => set('conditionNotes', e.target.value)}
            />
          </Field>

          {form.itemSpecifics.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-medium text-ink-secondary">Item specifics</p>
              <div className="space-y-2">
                {form.itemSpecifics.map(([name, value], i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      value={name}
                      aria-label={`Specific ${i + 1} name`}
                      onChange={(e) => {
                        const next = [...form.itemSpecifics];
                        next[i] = [e.target.value, value];
                        set('itemSpecifics', next);
                      }}
                      className="w-1/3"
                    />
                    <Input
                      value={value}
                      aria-label={`Specific ${i + 1} value`}
                      onChange={(e) => {
                        const next = [...form.itemSpecifics];
                        next[i] = [name, e.target.value];
                        set('itemSpecifics', next);
                      }}
                    />
                    <Button
                      size="sm"
                      onClick={() =>
                        set('itemSpecifics', form.itemSpecifics.filter((_, j) => j !== i))
                      }
                      aria-label={`Remove specific ${i + 1}`}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <Button
            size="sm"
            onClick={() => set('itemSpecifics', [...form.itemSpecifics, ['', '']])}
          >
            Add item specific
          </Button>

          {form.keywords.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-medium text-ink-secondary">Keywords</p>
              <div className="flex flex-wrap gap-1.5">
                {form.keywords.map((k, i) => (
                  <Badge key={i} tone="neutral">
                    {k}
                    <button
                      type="button"
                      onClick={() => set('keywords', form.keywords.filter((_, j) => j !== i))}
                      aria-label={`Remove keyword ${k}`}
                      className="ml-0.5 text-ink-muted hover:text-ink"
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      {/* ------------------------------ Research ---------------------------- */}
      <Card>
        <CardHeader
          title="4 · What does it actually sell for?"
          subtitle="Comparable listings from eBay."
        />
        <div className="space-y-4 p-5">
          {!researchConfigured ? (
            <Callout tone="warning" icon={<Info className="size-4" />} title="eBay keys aren't set">
              Add <code className="text-xs">EBAY_CLIENT_ID</code> and{' '}
              <code className="text-xs">EBAY_CLIENT_SECRET</code> to <code className="text-xs">.env</code> to
              pull comps. You can price by hand in the meantime.
            </Callout>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={form.title || 'Brand model key attributes'}
              className="min-w-[240px] flex-1"
              aria-label="Comp search query"
            />
            <Button onClick={runResearch} disabled={researching || !researchConfigured}>
              {researching ? <Spinner /> : <TrendingUp className="size-4" />}
              {researching ? 'Searching…' : 'Find comps'}
            </Button>
          </div>

          {researchError ? (
            <Callout tone="critical" icon={<CircleAlert className="size-4" />}>
              {researchError}
            </Callout>
          ) : null}

          {research ? <ResearchSummary result={research} /> : null}
        </div>
      </Card>

      {/* ----------------------------- Money -------------------------------- */}
      <Card>
        <CardHeader title="5 · Cost and price" subtitle="What you paid, and what you'll ask." />
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="What you paid" htmlFor="cost">
              <Input
                id="cost"
                type="number"
                step="0.01"
                min="0"
                value={form.costBasis}
                onChange={(e) => set('costBasis', e.target.value)}
                placeholder="0.00"
                className="tnum"
              />
            </Field>
            <Field label="List price" htmlFor="price">
              <Input
                id="price"
                type="number"
                step="0.01"
                min="0"
                value={form.listPrice}
                onChange={(e) => set('listPrice', e.target.value)}
                placeholder="0.00"
                className="tnum"
              />
            </Field>
            <Field label="Bought on" htmlFor="purchase-date">
              <Input
                id="purchase-date"
                type="date"
                value={form.purchaseDate}
                onChange={(e) => set('purchaseDate', e.target.value)}
              />
            </Field>
            <Field label="Sourced from" htmlFor="source">
              <Input
                id="source"
                value={form.sourceName}
                onChange={(e) => set('sourceName', e.target.value)}
                placeholder="Goodwill on 5th"
              />
            </Field>
          </div>

          {price > 0 && projection ? (
            <div className="rounded-lg border border-line bg-sunken p-4">
              <p className="mb-2 text-xs font-medium text-ink">
                If it sells at {formatMoney(price)} on eBay
              </p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-ink-muted">Est. fees</dt>
                  <dd className="tnum">−{formatMoney(projection.fees)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Your cost</dt>
                  <dd className="tnum">−{formatMoney(cost)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Profit</dt>
                  <dd
                    className={
                      projection.profit >= 0
                        ? 'font-medium text-good-text tnum'
                        : 'font-medium text-critical-text tnum'
                    }
                  >
                    {formatMoney(projection.profit)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Margin</dt>
                  <dd className="tnum">{formatPercent(projection.margin)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-ink-muted">
                Break-even is {formatMoney(breakEven)} before shipping. Fee estimates use
                standard eBay rates — your actual payout may differ.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Quantity" htmlFor="quantity">
              <Input
                id="quantity"
                type="number"
                min="1"
                value={form.quantity}
                onChange={(e) => set('quantity', e.target.value)}
                className="tnum"
              />
            </Field>
            <Field label="Weight (oz)" htmlFor="weight" hint="Used for shipping estimates.">
              <Input
                id="weight"
                type="number"
                step="0.1"
                min="0"
                value={form.weightOz}
                onChange={(e) => set('weightOz', e.target.value)}
                className="tnum"
              />
            </Field>
            <Field label="Storage location" htmlFor="location" hint="Bin, shelf, tote.">
              <Input
                id="location"
                value={form.location}
                onChange={(e) => set('location', e.target.value)}
                placeholder="Bin A3"
              />
            </Field>
            <Field label="SKU" htmlFor="sku" hint="Left blank, one is generated.">
              <Input
                id="sku"
                value={form.sku}
                onChange={(e) => set('sku', e.target.value)}
                placeholder="Auto"
              />
            </Field>
          </div>
        </div>
      </Card>

      {saveError ? (
        <Callout tone="critical" icon={<CircleAlert className="size-4" />}>
          {saveError}
        </Callout>
      ) : null}

      <div className="sticky bottom-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/90 p-3 shadow-float backdrop-blur-md">
        <p className="text-xs text-ink-muted">
          Saved as a draft. You choose where to list it on the next screen.
        </p>
        <Button variant="primary" onClick={save} disabled={!canSave}>
          {saving ? <Spinner /> : null}
          {saving ? 'Saving…' : 'Save item'}
          {!saving ? <ArrowRight className="size-4" /> : null}
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

export function ResearchSummary({ result }: { result: ResearchResult }) {
  const basis = result.soldAvailable && result.sold.count > 0 ? result.sold : result.active;
  const usingAsking = !result.soldAvailable || result.sold.count === 0;

  return (
    <div className="space-y-3">
      {result.notes.map((note, i) => (
        <Callout key={i} tone="warning" icon={<Info className="size-4" />}>
          {note}
        </Callout>
      ))}

      {basis.count > 0 ? (
        <div className="rounded-lg border border-line bg-sunken p-4">
          <p className="mb-2 text-xs font-medium text-ink">
            {usingAsking ? 'Active asking prices' : 'Sold prices'} · {basis.count} listings
          </p>
          <dl className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">25th percentile</dt>
              <dd className="tnum">{formatMoney(basis.p25 ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Median</dt>
              <dd className="text-base font-semibold tnum">{formatMoney(basis.median ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">75th percentile</dt>
              <dd className="tnum">{formatMoney(basis.p75 ?? 0)}</dd>
            </div>
          </dl>

          {result.sellThrough !== null ? (
            <p className="mt-2 text-xs text-ink-muted">
              Sell-through {formatPercent(result.sellThrough, 0)} — {result.sold.count} sold
              against {result.active.count} still listed.
            </p>
          ) : null}
        </div>
      ) : null}

      {result.comps.length > 0 ? (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface">
              <tr>
                <th className="border-b border-line px-3 py-2 text-left text-xs font-medium text-ink-muted">
                  Comparable listing
                </th>
                <th className="border-b border-line px-3 py-2 text-right text-xs font-medium text-ink-muted">
                  Price
                </th>
                <th className="border-b border-line px-3 py-2 text-right text-xs font-medium text-ink-muted">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {result.comps.slice(0, 40).map((c, i) => (
                <tr key={i}>
                  <td className="max-w-[320px] border-b border-line px-3 py-1.5">
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate hover:text-accent hover:underline"
                        title={c.title}
                      >
                        {c.title}
                      </a>
                    ) : (
                      <span className="block truncate" title={c.title}>
                        {c.title}
                      </span>
                    )}
                  </td>
                  <td className="border-b border-line px-3 py-1.5 text-right tnum">
                    {formatMoney(c.price)}
                  </td>
                  <td className="border-b border-line px-3 py-1.5 text-right">
                    <Badge tone={c.isSold ? 'good' : 'muted'}>
                      {c.isSold ? 'Sold' : 'Active'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
