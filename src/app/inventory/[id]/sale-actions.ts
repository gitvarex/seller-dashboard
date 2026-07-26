'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { MARKETPLACE_VALUES } from '@/lib/enums';
import { round2 } from '@/lib/money';

const saleSchema = z.object({
  itemId: z.string().min(1),
  marketplace: z.enum(MARKETPLACE_VALUES),
  salePrice: z.coerce.number().positive('Sale price must be above zero.'),
  shippingCharged: z.coerce.number().nonnegative().default(0),
  marketplaceFees: z.coerce.number().nonnegative().default(0),
  paymentFees: z.coerce.number().nonnegative().default(0),
  shippingCost: z.coerce.number().nonnegative().default(0),
  otherCosts: z.coerce.number().nonnegative().default(0),
  quantity: z.coerce.number().int().positive().default(1),
  soldAt: z.string().min(1),
  orderNumber: z.string().trim().max(60).optional(),
  buyerLocation: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export type SaleFormState = { error?: string; ok?: boolean };

export async function recordSale(
  _prev: SaleFormState,
  formData: FormData,
): Promise<SaleFormState> {
  const parsed = saleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };
  }

  const d = parsed.data;
  const soldAt = new Date(d.soldAt);
  if (Number.isNaN(soldAt.getTime())) return { error: 'That date could not be read.' };

  const item = await prisma.item.findUnique({
    where: { id: d.itemId },
    include: { listings: true },
  });
  if (!item) return { error: 'Item not found.' };

  const remaining = item.quantity - item.quantitySold;
  if (d.quantity > remaining) {
    return {
      error: `Only ${remaining} ${remaining === 1 ? 'unit is' : 'units are'} left in stock.`,
    };
  }

  const listing = item.listings.find((l) => l.marketplace === d.marketplace);

  // Snapshot cost basis onto the sale so editing the item's cost later never
  // silently rewrites historical profit.
  const costBasis = round2(item.costBasis * d.quantity);

  const sale = await prisma.sale.create({
    data: {
      itemId: d.itemId,
      listingId: listing?.id ?? null,
      marketplace: d.marketplace,
      orderNumber: d.orderNumber || null,
      quantity: d.quantity,
      salePrice: round2(d.salePrice),
      shippingCharged: round2(d.shippingCharged),
      marketplaceFees: round2(d.marketplaceFees),
      paymentFees: round2(d.paymentFees),
      shippingCost: round2(d.shippingCost),
      otherCosts: round2(d.otherCosts),
      costBasis,
      soldAt,
      buyerLocation: d.buyerLocation || null,
      notes: d.notes || null,
    },
  });

  // Ledger entries derived from the sale. Deleting the sale cascades these.
  const entries: { type: string; amount: number; description: string; category: string }[] = [
    {
      type: 'SALE',
      amount: round2(d.salePrice),
      description: `Sold ${item.title.slice(0, 60)}`,
      category: 'Revenue',
    },
  ];
  if (d.shippingCharged > 0) {
    entries.push({
      type: 'SHIPPING_INCOME',
      amount: round2(d.shippingCharged),
      description: 'Shipping collected from buyer',
      category: 'Revenue',
    });
  }
  const fees = round2(d.marketplaceFees + d.paymentFees);
  if (fees > 0) {
    entries.push({
      type: 'FEE',
      amount: -fees,
      description: `${d.marketplace} selling & processing fees`,
      category: 'Fees',
    });
  }
  if (d.shippingCost > 0) {
    entries.push({
      type: 'SHIPPING_COST',
      amount: -round2(d.shippingCost),
      description: 'Postage & packaging',
      category: 'Shipping',
    });
  }
  if (d.otherCosts > 0) {
    entries.push({
      type: 'EXPENSE',
      amount: -round2(d.otherCosts),
      description: 'Other costs on this sale',
      category: 'Fees',
    });
  }

  await prisma.transaction.createMany({
    data: entries.map((e) => ({
      date: soldAt,
      type: e.type,
      amount: e.amount,
      description: e.description,
      category: e.category,
      marketplace: d.marketplace,
      itemId: d.itemId,
      saleId: sale.id,
      origin: 'AUTO',
    })),
  });

  const quantitySold = item.quantitySold + d.quantity;
  const soldOut = quantitySold >= item.quantity;

  await prisma.item.update({
    where: { id: d.itemId },
    data: { quantitySold, ...(soldOut ? { status: 'SOLD' } : {}) },
  });

  // Mark the winning listing sold; when the last unit goes, close the rest so
  // the seller isn't left with live listings for something they no longer have.
  if (listing) {
    await prisma.listing.update({
      where: { id: listing.id },
      data: { status: 'SOLD', endedAt: soldAt },
    });
  }
  if (soldOut) {
    await prisma.listing.updateMany({
      where: { itemId: d.itemId, status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt: soldAt },
    });
  }

  revalidatePath(`/inventory/${d.itemId}`);
  revalidatePath('/inventory');
  revalidatePath('/sales');
  revalidatePath('/transactions');
  revalidatePath('/listings');
  revalidatePath('/');

  return { ok: true };
}
