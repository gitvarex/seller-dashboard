'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { confirmItemCosts, skipItemCosts } from '@/lib/cogs';

const confirmSchema = z.object({
  /** One or many: the grouped path sends every item sharing a title. */
  itemIds: z.array(z.string().min(1)).min(1).max(500),
  // Zero is valid and meaningful here: it records "this was free".
  unitCost: z.coerce
    .number()
    .nonnegative('A cost cannot be negative.')
    .max(1_000_000, 'That cost looks like a typo.'),
  purchaseDate: z.string().trim().optional(),
  sourceName: z.string().trim().max(120).optional(),
  /** Set when re-entering a cost this queue already wrote, to fix a typo. */
  overwrite: z.boolean().optional(),
});

export type CostActionResult =
  | { ok: true; salesUpdated: number; profitCorrection: number }
  | { ok: false; error: string };

/** Revalidate every surface that quotes a profit figure. */
function revalidateMoneyViews() {
  revalidatePath('/sales/costs');
  revalidatePath('/sales');
  revalidatePath('/inventory');
  revalidatePath('/transactions');
  revalidatePath('/');
}

export async function confirmCost(input: unknown): Promise<CostActionResult> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check that cost.' };
  }

  const { itemIds, unitCost, purchaseDate, sourceName, overwrite } = parsed.data;

  let parsedDate: Date | null | undefined;
  if (purchaseDate !== undefined) {
    if (purchaseDate === '') {
      parsedDate = null;
    } else {
      const d = new Date(purchaseDate);
      if (Number.isNaN(d.getTime())) return { ok: false, error: 'That date could not be read.' };
      parsedDate = d;
    }
  }

  try {
    const result = await confirmItemCosts(itemIds, unitCost, {
      purchaseDate: parsedDate,
      sourceName,
      overwrite,
    });
    revalidateMoneyViews();
    return { ok: true, ...result };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'That cost could not be saved.',
    };
  }
}

export async function markCostUnknown(itemIds: string[]): Promise<CostActionResult> {
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return { ok: false, error: 'Nothing to update.' };
  }
  try {
    await skipItemCosts(itemIds);
    revalidateMoneyViews();
    return { ok: true, salesUpdated: 0, profitCorrection: 0 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Those items could not be updated.',
    };
  }
}
