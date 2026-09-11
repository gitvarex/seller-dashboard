'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { MARKETPLACE_VALUES, type Marketplace } from '@/lib/enums';
import { fetchEbayOrders } from '@/lib/sync/ebay-orders';
import { importOrders } from '@/lib/sync/import';
import {
  guessMapping,
  derivesOrderId,
  IMPORT_FIELDS,
  mapCsvRows,
  mergeByOrderId,
  parseCsv,
  type ColumnMapping,
} from '@/lib/sync/csv';
import { EbayNotConnectedError } from '@/lib/ebay/auth';
import { EbayNotConfiguredError } from '@/lib/ebay/config';
import type { ImportResult } from '@/lib/sync/types';

function revalidateAfterImport() {
  revalidatePath('/sales');
  revalidatePath('/sales/import');
  revalidatePath('/transactions');
  revalidatePath('/inventory');
  revalidatePath('/');
}

/* -------------------------------------------------------------------------- */
/* eBay API sync                                                               */
/* -------------------------------------------------------------------------- */

const ebaySyncSchema = z.object({
  since: z.string().min(1),
  until: z.string().optional(),
});

export type EbaySyncState =
  | { status: 'idle' }
  | { status: 'error'; error: string }
  | { status: 'done'; result: ImportResult; truncated: boolean };

export async function syncEbayOrders(
  _prev: EbaySyncState,
  formData: FormData,
): Promise<EbaySyncState> {
  const parsed = ebaySyncSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: 'error', error: 'Pick a valid date range.' };

  const since = new Date(parsed.data.since);
  const until = parsed.data.until ? new Date(parsed.data.until) : undefined;

  if (Number.isNaN(since.getTime())) {
    return { status: 'error', error: 'That start date could not be read.' };
  }
  if (until && Number.isNaN(until.getTime())) {
    return { status: 'error', error: 'That end date could not be read.' };
  }
  if (until && until < since) {
    return { status: 'error', error: 'The end date is before the start date.' };
  }

  try {
    const { orders, truncated } = await fetchEbayOrders({ since, until });

    const result = await importOrders(orders, {
      marketplace: 'EBAY',
      source: 'EBAY_API',
      rangeStart: since,
      rangeEnd: until ?? null,
    });

    revalidateAfterImport();
    return { status: 'done', result, truncated };
  } catch (err) {
    if (err instanceof EbayNotConnectedError || err instanceof EbayNotConfiguredError) {
      return { status: 'error', error: err.message };
    }
    return {
      status: 'error',
      error: err instanceof Error ? err.message : 'The eBay sync failed.',
    };
  }
}

/* -------------------------------------------------------------------------- */
/* CSV import                                                                  */
/* -------------------------------------------------------------------------- */

export interface CsvAnalysis {
  headers: string[];
  mapping: ColumnMapping;
  sampleRows: Record<string, string>[];
  totalRows: number;
  parseErrors: string[];
}

/** Step 1: read the file, find the header row, guess the column mapping. */
export async function analyzeCsv(
  formData: FormData,
): Promise<{ ok: true; analysis: CsvAnalysis } | { ok: false; error: string }> {
  const file = formData.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'No file was uploaded.' };
  if (file.size > 20 * 1024 * 1024) {
    return { ok: false, error: 'That file is over 20MB. Split it into smaller exports.' };
  }

  // Optional: an unrecognised value just means generic matching, which is the
  // right behaviour for a file dropped before a marketplace is chosen.
  const rawMarketplace = formData.get('marketplace');
  const marketplace = MARKETPLACE_VALUES.includes(rawMarketplace as never)
    ? (rawMarketplace as (typeof MARKETPLACE_VALUES)[number])
    : undefined;

  const text = await file.text();
  const parsed = parseCsv(text);

  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    return {
      ok: false,
      error: 'No data rows found. Is this a CSV export of your sales?',
    };
  }

  return {
    ok: true,
    analysis: {
      headers: parsed.headers,
      mapping: guessMapping(parsed.headers, marketplace),
      sampleRows: parsed.rows.slice(0, 5),
      totalRows: parsed.rows.length,
      parseErrors: parsed.parseErrors,
    },
  };
}

const commitSchema = z.object({
  marketplace: z.enum(MARKETPLACE_VALUES),
  mapping: z.record(z.string(), z.string()),
  dryRun: z.boolean().default(false),
  filename: z.string().max(200).optional(),
});

export interface CsvImportOutcome {
  result: ImportResult;
  rejected: { row: number; reason: string }[];
  dryRun: boolean;
}

/**
 * Step 2: map and import.
 *
 * The file is re-read from the client on commit rather than cached
 * server-side between steps — a stashed upload would need cleanup, expiry,
 * and a place to live, and re-reading a local file costs nothing.
 */
export async function commitCsvImport(
  formData: FormData,
): Promise<{ ok: true; outcome: CsvImportOutcome } | { ok: false; error: string }> {
  const file = formData.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'No file was uploaded.' };

  let mappingRaw: unknown;
  try {
    mappingRaw = JSON.parse(String(formData.get('mapping') ?? '{}'));
  } catch {
    return { ok: false, error: 'The column mapping could not be read.' };
  }

  const parsedInput = commitSchema.safeParse({
    marketplace: formData.get('marketplace'),
    mapping: mappingRaw,
    dryRun: formData.get('dryRun') === '1',
    filename: file.name,
  });

  if (!parsedInput.success) {
    return { ok: false, error: parsedInput.error.issues[0]?.message ?? 'Invalid request.' };
  }

  const { marketplace, mapping, dryRun, filename } = parsedInput.data;

  // Order id is required, but some exports carry none and have one derived
  // from the row — there is no column for the user to map in that case.
  const required = (['externalOrderId', 'soldAt', 'title', 'salePrice'] as const).filter(
    (key) => !(key === 'externalOrderId' && derivesOrderId(marketplace as Marketplace)),
  );

  for (const key of required) {
    if (!mapping[key]) {
      const label = IMPORT_FIELDS.find((f) => f.key === key)?.label ?? key;
      return { ok: false, error: `Map a column to "${label}" before importing.` };
    }
  }

  const parsed = parseCsv(await file.text());
  const { orders, rejected } = mapCsvRows(
    parsed.rows,
    mapping as ColumnMapping,
    marketplace as Marketplace,
  );
  const merged = mergeByOrderId(orders);

  if (merged.length === 0) {
    return {
      ok: false,
      error:
        rejected.length > 0
          ? `No usable rows. First problem — row ${rejected[0].row}: ${rejected[0].reason}`
          : 'No usable rows found in that file.',
    };
  }

  const result = await importOrders(merged, {
    marketplace: marketplace as Marketplace,
    source: 'CSV',
    filename,
    dryRun,
    // Rows that never became orders still belong in the run record.
    preSkipped: rejected.length,
  });

  if (!dryRun) revalidateAfterImport();

  return { ok: true, outcome: { result, rejected, dryRun } };
}
