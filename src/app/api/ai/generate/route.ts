import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AiNotConfiguredError, generateListingDraft, isAiConfigured } from '@/lib/ai/gemini';
import { readStoredPhoto } from '@/lib/uploads';

export const runtime = 'nodejs';
// Vision calls over several photos routinely take 20-40s.
export const maxDuration = 120;

const bodySchema = z.object({
  photoUrls: z.array(z.string().min(1)).min(1, 'At least one photo is required.').max(8),
  notes: z.string().max(2000).optional(),
  categoryHint: z.string().max(120).optional(),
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

  // Check configuration before touching the filesystem: an unset API key is
  // the common case, and it deserves the clearer error.
  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: new AiNotConfiguredError().message, configured: false },
      { status: 501 },
    );
  }

  let photos: { data: Buffer; mimeType: string }[];
  try {
    photos = await Promise.all(
      parsed.data.photoUrls.map(async (url) => ({
        data: await readStoredPhoto(url),
        mimeType: 'image/jpeg',
      })),
    );
  } catch {
    // Never surface the raw ENOENT — it carries the absolute server path.
    return NextResponse.json(
      { error: 'One of those photos is no longer on disk. Re-upload it and try again.' },
      { status: 400 },
    );
  }

  try {
    const { draft, model } = await generateListingDraft({
      photos,
      notes: parsed.data.notes,
      categoryHint: parsed.data.categoryHint,
    });

    return NextResponse.json({ draft, model });
  } catch (err) {
    if (err instanceof AiNotConfiguredError) {
      // 501 rather than 500: the request was fine, the server just can't do it.
      return NextResponse.json({ error: err.message, configured: false }, { status: 501 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Listing generation failed.' },
      { status: 502 },
    );
  }
}
