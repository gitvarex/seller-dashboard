'use client';

import { useRef, useState, useTransition } from 'react';
import { CircleAlert, FileSpreadsheet, Info, Upload } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Field,
  Select,
  Spinner,
} from '@/components/ui';
import {
  CSV_PRESETS,
  derivesOrderId,
  IMPORT_FIELDS,
  type ColumnMapping,
  type ImportFieldKey,
} from '@/lib/sync/csv';
import { MARKETPLACE_LABELS, type Marketplace } from '@/lib/enums';
import { ImportResultPanel } from './import-result';
import {
  analyzeCsv,
  commitCsvImport,
  type CsvAnalysis,
  type CsvImportOutcome,
} from './actions';

/**
 * Three steps: pick a file, confirm the column mapping against a live preview,
 * import.
 *
 * The mapping step is not skippable even when auto-detection is confident.
 * Marketplace export formats change without warning, and a wrong column
 * silently writes wrong money into your books — cheaper to glance at a
 * preview than to unpick it later.
 */
export function CsvImportPanel() {
  const [marketplace, setMarketplace] = useState<Marketplace>('MERCARI');
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<CsvAnalysis | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [outcome, setOutcome] = useState<CsvImportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const preset = CSV_PRESETS.find((p) => p.marketplace === marketplace);

  function reset() {
    setFile(null);
    setAnalysis(null);
    setMapping({});
    setOutcome(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  /**
   * Analyse the file for a given marketplace.
   *
   * The marketplace is part of the request because column *meaning* differs by
   * marketplace, not just column names — Mercari's "Buyer Shipping Fee" is
   * money the buyer paid Mercari, not seller revenue, so it must not be
   * mapped as income the way eBay's shipping column is.
   */
  function analyze(selected: File, forMarketplace: Marketplace) {
    startTransition(async () => {
      const body = new FormData();
      body.append('file', selected);
      body.append('marketplace', forMarketplace);
      const res = await analyzeCsv(body);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setAnalysis(res.analysis);
      setMapping(res.analysis.mapping);
    });
  }

  function onFile(selected: File) {
    setFile(selected);
    setAnalysis(null);
    setOutcome(null);
    setError(null);
    analyze(selected, marketplace);
  }

  /** Re-guess against the new marketplace's rules rather than keep a mapping
   *  built for a different one. */
  function onMarketplaceChange(next: Marketplace) {
    setMarketplace(next);
    setOutcome(null);
    setError(null);
    if (file) analyze(file, next);
  }

  function run(dryRun: boolean) {
    if (!file) return;
    setError(null);

    startTransition(async () => {
      const body = new FormData();
      body.append('file', file);
      body.append('marketplace', marketplace);
      body.append('mapping', JSON.stringify(mapping));
      body.append('dryRun', dryRun ? '1' : '0');

      const res = await commitCsvImport(body);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOutcome(res.outcome);
    });
  }

  // Depop ships no order id, so one is derived from the row. The field is
  // still required — it just isn't the user's to supply.
  const orderIdDerived = derivesOrderId(marketplace);
  const missingRequired = IMPORT_FIELDS.filter(
    (f) => f.required && !mapping[f.key] && !(f.key === 'externalOrderId' && orderIdDerived),
  );

  // Columns present in the file that nothing reads. Auto-detection deliberately
  // doesn't guess at ambiguous ones — Mercari's "Shipping Fee" is buyer-paid on
  // some exports and seller-paid on others, and a confident wrong guess writes
  // bad money into the books. Listing them means nothing vanishes unnoticed.
  const mappedColumns = new Set(Object.values(mapping));
  const unmapped = (analysis?.headers ?? []).filter((h) => !mappedColumns.has(h));

  return (
    <div className="space-y-4 p-5">
      <Field
        label="Which marketplace is this export from?"
        htmlFor="csv-marketplace"
        hint={preset?.where}
      >
        <Select
          id="csv-marketplace"
          value={marketplace}
          onChange={(e) => onMarketplaceChange(e.target.value as Marketplace)}
          className="max-w-sm"
        >
          {CSV_PRESETS.map((p) => (
            <option key={p.marketplace} value={p.marketplace}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>

      {/* ------------------------------ Step 1 ------------------------------ */}
      <div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => inputRef.current?.click()} disabled={pending}>
            <Upload className="size-4" />
            Choose CSV
          </Button>
          {file ? (
            <span className="flex items-center gap-2 text-sm text-ink-secondary">
              <FileSpreadsheet className="size-4 text-ink-muted" aria-hidden />
              {file.name}
              {analysis ? (
                <Badge tone="neutral">{analysis.totalRows} rows</Badge>
              ) : pending ? (
                <Spinner className="text-accent" />
              ) : null}
            </span>
          ) : null}
          {file ? (
            <button
              type="button"
              onClick={reset}
              className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <Callout tone="critical" icon={<CircleAlert className="size-4" />}>
          {error}
        </Callout>
      ) : null}

      {/* ------------------------------ Step 2 ------------------------------ */}
      {analysis ? (
        <>
          {analysis.parseErrors.length > 0 ? (
            <Callout tone="warning">
              <p className="font-medium">The file had some irregular rows:</p>
              <ul className="mt-1 list-inside list-disc text-xs">
                {analysis.parseErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Callout>
          ) : null}

          <div>
            <p className="mb-1 text-xs font-medium text-ink-secondary">
              Check the columns
            </p>
            <p className="mb-3 text-xs text-ink-muted">
              Auto-detected from the header row. Fix anything wrong — the sample values
              show what each choice will actually read.
            </p>

            <div className="space-y-2">
              {IMPORT_FIELDS.map((field) => {
                const selected = mapping[field.key];
                const sample = selected
                  ? analysis.sampleRows.map((r) => r[selected]).find((v) => v?.trim())
                  : undefined;

                return (
                  <div
                    key={field.key}
                    className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[190px_1fr_150px]"
                  >
                    <label
                      htmlFor={`map-${field.key}`}
                      className="text-xs text-ink-secondary"
                    >
                      {field.label}
                      {field.required ? (
                        <span className="ml-1 text-critical-text" aria-label="required">
                          *
                        </span>
                      ) : null}
                    </label>

                    <Select
                      id={`map-${field.key}`}
                      value={selected ?? ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        setMapping((m) => {
                          const next = { ...m };
                          if (value) next[field.key as ImportFieldKey] = value;
                          else delete next[field.key as ImportFieldKey];
                          return next;
                        });
                        setOutcome(null);
                      }}
                    >
                      <option value="">
                        {field.required ? '— pick a column —' : '— not in this file —'}
                      </option>
                      {analysis.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>

                    <span className="truncate text-xs text-ink-muted" title={sample}>
                      {sample ? `e.g. ${sample}` : selected ? 'blank in sample' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {orderIdDerived && !mapping.externalOrderId ? (
            <Callout tone="neutral" icon={<Info className="size-4" />}>
              {MARKETPLACE_LABELS[marketplace]}&apos;s export has no order number, so one
              is built from each sale&apos;s date, time and buyer. That stays the same in
              every export, so re-importing an overlapping period updates these sales
              instead of duplicating them.
            </Callout>
          ) : null}

          {missingRequired.length > 0 ? (
            <Callout tone="warning">
              Still need a column for:{' '}
              {missingRequired.map((f) => f.label).join(', ')}.
            </Callout>
          ) : null}

          {unmapped.length > 0 ? (
            <Callout tone="neutral" icon={<Info className="size-4" />}>
              <p>
                {unmapped.length} {unmapped.length === 1 ? 'column is' : 'columns are'} not
                being read:{' '}
                <span className="text-ink">{unmapped.join(', ')}</span>
              </p>
              <p className="mt-1 text-xs">
                Fine if they&apos;re not money. If one of them is a fee or a shipping
                charge, map it above — anything left unmapped is simply ignored.
              </p>
            </Callout>
          ) : null}

          {!mapping.marketplaceFees ? (
            <Callout tone="neutral">
              No fee column mapped, so {MARKETPLACE_LABELS[marketplace]}&apos;s standard
              rates will be estimated. If your export has a fee column, mapping it gives
              you exact profit instead.
            </Callout>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => run(true)}
              disabled={pending || missingRequired.length > 0}
            >
              {pending ? <Spinner /> : null}
              Preview
            </Button>
            <Button
              variant="primary"
              onClick={() => run(false)}
              disabled={pending || missingRequired.length > 0}
            >
              {pending ? <Spinner /> : null}
              Import {analysis.totalRows} rows
            </Button>
          </div>
        </>
      ) : null}

      {/* ------------------------------ Step 3 ------------------------------ */}
      {outcome ? (
        <ImportResultPanel
          result={outcome.result}
          rejected={outcome.rejected}
          dryRun={outcome.dryRun}
        />
      ) : null}
    </div>
  );
}
