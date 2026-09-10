'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { confirmItemCost, skipItemCost } from '@/lib/cogs';

const confirmSchema = z.object({
  itemId: z.string().min(1),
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

  const { itemId, unitCost, purchaseDate, sourceName, overwrite } = parsed.data;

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
    const result = await confirmItemCost(itemId, unitCost, {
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

export async function markCostUnknown(itemId: string): Promise<CostActionResult> {
  if (!itemId) return { ok: false, error: 'Item not found.' };
  try {
    await skipItemCost(itemId);
    revalidateMoneyViews();
    return { ok: true, salesUpdated: 0, profitCorrection: 0 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'That item could not be updated.',
    };
  }
}
