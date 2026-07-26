'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { OUTFLOW_TYPES, TRANSACTION_TYPE_VALUES } from '@/lib/enums';
import { round2 } from '@/lib/money';

const schema = z.object({
  date: z.string().min(1, 'Pick a date.'),
  type: z.enum(TRANSACTION_TYPE_VALUES),
  // Entered as a positive magnitude; the type decides the sign.
  amount: z.coerce.number().positive('Amount must be greater than zero.'),
  description: z.string().trim().min(1, 'Add a short description.').max(200),
  category: z.string().trim().max(60).optional(),
});

export type TransactionFormState = { error?: string; ok?: boolean };

export async function createTransaction(
  _prev: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };
  }

  const { date, type, amount, description, category } = parsed.data;

  // The user types a magnitude; outflow types are stored negative so the
  // ledger sums correctly without special-casing at read time.
  const signed = OUTFLOW_TYPES.includes(type) ? -round2(amount) : round2(amount);

  const parsedDate = new Date(date);
  if (Number.isNaN(parsedDate.getTime())) {
    return { error: 'That date could not be read.' };
  }

  await prisma.transaction.create({
    data: {
      date: parsedDate,
      type,
      amount: signed,
      description,
      category: category || null,
      origin: 'MANUAL',
    },
  });

  revalidatePath('/transactions');
  revalidatePath('/');
  return { ok: true };
}
