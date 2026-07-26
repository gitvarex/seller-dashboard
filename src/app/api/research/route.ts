import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getResearchProvider, researchItem } from '@/lib/research';
import { EbayNotConfiguredError } from '@/lib/ebay/config';

export const runtime = 'nodejs';
export const maxDuration = 60;

const bodySchema = z.object({
  query: z.string().trim().min(2, 'Enter something to search for.').max(120),
  condition: z.string().max(40).optional(),
  /** When present, the results are persisted against the item. */
  itemId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request.' },
      { status: 400 },
    );
  }

  const { query, condition, itemId } = parsed.data;

  try {
    const result = itemId
      ? await researchItem(itemId, query, { condition })
      : await getResearchProvider().research(query, { condition });

    return NextResponse.json({ result });
  } catch (err) {
    if (err instanceof EbayNotConfiguredError) {
      return NextResponse.json({ error: err.message, configured: false }, { status: 501 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Comp research failed.' },
      { status: 502 },
    );
  }
}
