'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { CONDITION_VALUES, ITEM_STATUS_VALUES, MARKETPLACE_VALUES } from '@/lib/enums';
import { crossList } from '@/lib/marketplaces';
import { recomputeItemComps } from '@/lib/research';
import { round2 } from '@/lib/money';
import { deleteStoredPhoto } from '@/lib/uploads';
import { suggestSku } from '@/lib/utils';

/* -------------------------------------------------------------------------- */
/* Create                                                                      */
/* -------------------------------------------------------------------------- */

const photoSchema = z.object({
  url: z.string().min(1),
  filename: z.string().min(1),
  mimeType: z.string().default('image/jpeg'),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  bytes: z.number().int().nonnegative().nullable().optional(),
});

const itemSchema = z.object({
  sku: z.string().trim().max(48).optional(),
  title: z.string().trim().min(1, 'A title is required.').max(120),
  description: z.string().max(8000).default(''),
  brand: z.string().trim().max(80).nullish(),
  category: z.string().trim().max(120).nullish(),
  condition: z.enum(CONDITION_VALUES).default('USED_GOOD'),
  conditionNotes: z.string().max(1000).nullish(),
  costBasis: z.number().nonnegative().default(0),
  purchaseDate: z.string().nullish(),
  sourceName: z.string().trim().max(120).nullish(),
  quantity: z.number().int().positive().max(9999).default(1),
  location: z.string().trim().max(80).nullish(),
  listPrice: z.number().nonnegative().nullish(),
  weightOz: z.number().positive().max(10000).nullish(),
  lengthIn: z.number().positive().max(200).nullish(),
  widthIn: z.number().positive().max(200).nullish(),
  heightIn: z.number().positive().max(200).nullish(),
  notes: z.string().max(4000).nullish(),
  keywords: z.array(z.string().max(60)).max(20).default([]),
  itemSpecifics: z.record(z.string().max(60), z.string().max(300)).default({}),
  aiModel: z.string().max(80).nullish(),
  photos: z.array(photoSchema).max(24).default([]),
});

export type CreateItemResult =
  | { ok: true; id: string; sku: string }
  | { ok: false; error: string };

export async function createItem(input: unknown): Promise<CreateItemResult> {
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue.path.join('.') || 'Form'}: ${issue.message}` };
  }

  const data = parsed.data;
  const sku = data.sku?.trim() || (await nextSku(data.title));

  const existing = await prisma.item.findUnique({ where: { sku } });
  if (existing) {
    return { ok: false, error: `SKU "${sku}" is already used by another item.` };
  }

  const purchaseDate = data.purchaseDate ? new Date(data.purchaseDate) : null;
  if (purchaseDate && Number.isNaN(purchaseDate.getTime())) {
    return { ok: false, error: 'That purchase date could not be read.' };
  }

  const item = await prisma.item.create({
    data: {
      sku,
      title: data.title,
      description: data.description,
      brand: data.brand || null,
      category: data.category || null,
      condition: data.condition,
      conditionNotes: data.conditionNotes || null,
      costBasis: round2(data.costBasis),
      purchaseDate,
      sourceName: data.sourceName || null,
      quantity: data.quantity,
      location: data.location || null,
      listPrice: data.listPrice != null ? round2(data.listPrice) : null,
      weightOz: data.weightOz ?? null,
      lengthIn: data.lengthIn ?? null,
      widthIn: data.widthIn ?? null,
      heightIn: data.heightIn ?? null,
      notes: data.notes || null,
      keywords: data.keywords,
      itemSpecifics: data.itemSpecifics,
      aiModel: data.aiModel || null,
      aiGeneratedAt: data.aiModel ? new Date() : null,
      status: 'DRAFT',
      photos: {
        create: data.photos.map((p, i) => ({
          url: p.url,
          filename: p.filename,
          mimeType: p.mimeType,
          width: p.width ?? null,
          height: p.height ?? null,
          bytes: p.bytes ?? null,
          position: i,
        })),
      },
    },
  });

  // Buying inventory is a cash event; record it so the ledger stays honest.
  if (data.costBasis > 0) {
    await prisma.transaction.create({
      data: {
        date: purchaseDate ?? new Date(),
        type: 'PURCHASE',
        amount: -round2(data.costBasis * data.quantity),
        description: `Bought ${data.title.slice(0, 60)}`,
        category: 'Inventory',
        itemId: item.id,
        origin: 'AUTO',
      },
    });
  }

  revalidatePath('/inventory');
  revalidatePath('/');
  return { ok: true, id: item.id, sku };
}

async function nextSku(title: string): Promise<string> {
  const count = await prisma.item.count();
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = suggestSku(title, count + 1 + attempt);
    const clash = await prisma.item.findUnique({ where: { sku: candidate } });
    if (!clash) return candidate;
  }
  return `ITEM-${Date.now()}`;
}

/* -------------------------------------------------------------------------- */
/* Update                                                                      */
/* -------------------------------------------------------------------------- */

const updateSchema = itemSchema
  .omit({ photos: true, sku: true })
  .partial()
  .extend({ status: z.enum(ITEM_STATUS_VALUES).optional() });

export async function updateItem(
  id: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue.path.join('.') || 'Form'}: ${issue.message}` };
  }

  const d = parsed.data;
  const purchaseDate = d.purchaseDate ? new Date(d.purchaseDate) : undefined;
  if (purchaseDate && Number.isNaN(purchaseDate.getTime())) {
    return { ok: false, error: 'That purchase date could not be read.' };
  }

  await prisma.item.update({
    where: { id },
    data: {
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.brand !== undefined ? { brand: d.brand || null } : {}),
      ...(d.category !== undefined ? { category: d.category || null } : {}),
      ...(d.condition !== undefined ? { condition: d.condition } : {}),
      ...(d.conditionNotes !== undefined ? { conditionNotes: d.conditionNotes || null } : {}),
      ...(d.costBasis !== undefined ? { costBasis: round2(d.costBasis) } : {}),
      ...(purchaseDate !== undefined ? { purchaseDate } : {}),
      ...(d.sourceName !== undefined ? { sourceName: d.sourceName || null } : {}),
      ...(d.quantity !== undefined ? { quantity: d.quantity } : {}),
      ...(d.location !== undefined ? { location: d.location || null } : {}),
      ...(d.listPrice !== undefined
        ? { listPrice: d.listPrice != null ? round2(d.listPrice) : null }
        : {}),
      ...(d.weightOz !== undefined ? { weightOz: d.weightOz ?? null } : {}),
      ...(d.lengthIn !== undefined ? { lengthIn: d.lengthIn ?? null } : {}),
      ...(d.widthIn !== undefined ? { widthIn: d.widthIn ?? null } : {}),
      ...(d.heightIn !== undefined ? { heightIn: d.heightIn ?? null } : {}),
      ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
      ...(d.keywords !== undefined ? { keywords: d.keywords } : {}),
      ...(d.itemSpecifics !== undefined ? { itemSpecifics: d.itemSpecifics } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
    },
  });

  revalidatePath(`/inventory/${id}`);
  revalidatePath('/inventory');
  revalidatePath('/');
  return { ok: true };
}

export async function deleteItem(id: string): Promise<{ ok: boolean; error?: string }> {
  const item = await prisma.item.findUnique({
    where: { id },
    include: { photos: true, sales: { select: { id: true } } },
  });
  if (!item) return { ok: false, error: 'Item not found.' };

  if (item.sales.length > 0) {
    return {
      ok: false,
      error:
        'This item has recorded sales. Archive it instead so the sales history stays intact.',
    };
  }

  await Promise.all(item.photos.map((p) => deleteStoredPhoto(p.url)));
  await prisma.item.delete({ where: { id } });

  revalidatePath('/inventory');
  revalidatePath('/');
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Cross-listing                                                               */
/* -------------------------------------------------------------------------- */

const crossListSchema = z.object({
  itemId: z.string().min(1),
  marketplaces: z.array(z.enum(MARKETPLACE_VALUES)).min(1, 'Pick at least one marketplace.'),
  price: z.number().positive('Set a price above zero.'),
});

export async function crossListItem(input: unknown) {
  const parsed = crossListSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? 'Invalid request.',
    };
  }

  const { itemId, marketplaces, price } = parsed.data;

  await prisma.item.update({ where: { id: itemId }, data: { listPrice: round2(price) } });
  const outcomes = await crossList(itemId, marketplaces, { price: round2(price) });

  revalidatePath(`/inventory/${itemId}`);
  revalidatePath('/inventory');
  revalidatePath('/listings');
  revalidatePath('/');

  return {
    ok: true as const,
    outcomes: outcomes.map((o) => ({
      marketplace: o.marketplace,
      label: o.label,
      kind: o.kind,
      success: o.result.ok,
      message: o.result.ok ? o.result.message : o.result.error,
      url: o.result.ok ? o.result.externalUrl : null,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Manual comps                                                                */
/* -------------------------------------------------------------------------- */

const compSchema = z.object({
  itemId: z.string().min(1),
  title: z.string().trim().min(1, 'Give the comp a title.').max(200),
  price: z.number().positive('Price must be above zero.'),
  marketplace: z.enum(MARKETPLACE_VALUES).default('EBAY'),
  isSold: z.boolean().default(true),
  url: z.string().trim().max(500).optional(),
});

export async function addManualComp(input: unknown) {
  const parsed = compSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Invalid comp.' };
  }

  const d = parsed.data;
  await prisma.comp.create({
    data: {
      itemId: d.itemId,
      marketplace: d.marketplace,
      title: d.title,
      price: round2(d.price),
      isSold: d.isSold,
      soldAt: d.isSold ? new Date() : null,
      url: d.url || null,
      query: 'Entered by hand',
    },
  });

  await recomputeItemComps(d.itemId);
  revalidatePath(`/inventory/${d.itemId}`);
  return { ok: true as const };
}

export async function deleteComp(compId: string, itemId: string) {
  await prisma.comp.deleteMany({ where: { id: compId, itemId } });
  await recomputeItemComps(itemId);
  revalidatePath(`/inventory/${itemId}`);
  return { ok: true as const };
}
