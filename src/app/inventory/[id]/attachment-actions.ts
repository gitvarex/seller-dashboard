'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import {
  ATTACHMENT_KINDS,
  AttachmentError,
  deleteAttachment,
  storeAttachment,
} from '@/lib/attachments';

export type AttachmentResult = { ok: true } | { ok: false; error: string };

const uploadSchema = z
  .object({
    kind: z.enum(ATTACHMENT_KINDS),
    itemId: z.string().min(1).optional(),
    saleId: z.string().min(1).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  // Filed against one or the other, never both and never neither: an
  // attachment with no owner would be invisible and never cleaned up.
  .refine((d) => Boolean(d.itemId) !== Boolean(d.saleId), {
    message: 'An attachment belongs to either an item or a sale.',
  });

export async function uploadAttachment(formData: FormData): Promise<AttachmentResult> {
  const file = formData.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'No file was selected.' };

  const parsed = uploadSchema.safeParse({
    kind: formData.get('kind'),
    itemId: formData.get('itemId') || undefined,
    saleId: formData.get('saleId') || undefined,
    notes: formData.get('notes') || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  }

  const { kind, itemId, saleId, notes } = parsed.data;

  // Resolve the item now so the page can be revalidated either way — a sale's
  // attachment is shown on its item's page.
  const ownerItemId = itemId
    ? itemId
    : (await prisma.sale.findUnique({ where: { id: saleId }, select: { itemId: true } }))?.itemId;

  if (!ownerItemId) return { ok: false, error: 'That item or sale no longer exists.' };

  try {
    const stored = await storeAttachment(file);
    await prisma.attachment.create({
      data: {
        kind,
        filename: stored.filename,
        storedName: stored.storedName,
        mimeType: stored.mimeType,
        bytes: stored.bytes,
        notes: notes || null,
        itemId: itemId ?? null,
        saleId: saleId ?? null,
      },
    });
  } catch (err) {
    if (err instanceof AttachmentError) return { ok: false, error: err.message };
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'That file could not be saved.',
    };
  }

  revalidatePath(`/inventory/${ownerItemId}`);
  revalidatePath('/sales');
  return { ok: true };
}

export async function removeAttachment(id: string): Promise<AttachmentResult> {
  const attachment = await prisma.attachment.findUnique({
    where: { id },
    select: { storedName: true, itemId: true, sale: { select: { itemId: true } } },
  });
  if (!attachment) return { ok: false, error: 'That attachment no longer exists.' };

  // Delete the row first: a row pointing at a missing file is a broken link,
  // where a file with no row is merely orphaned.
  await prisma.attachment.delete({ where: { id } });
  await deleteAttachment(attachment.storedName);

  const ownerItemId = attachment.itemId ?? attachment.sale?.itemId;
  if (ownerItemId) revalidatePath(`/inventory/${ownerItemId}`);
  revalidatePath('/sales');
  return { ok: true };
}
