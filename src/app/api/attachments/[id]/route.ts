import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { readAttachment } from '@/lib/attachments';

export const runtime = 'nodejs';

/**
 * Serve a receipt or invoice.
 *
 * These files sit outside `public/` precisely so they are not static assets,
 * so this route is the only way to them. It looks the record up by id rather
 * than taking a path, which means a caller cannot ask for a file that has no
 * row — and the stored name never appears in a URL.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const attachment = await prisma.attachment.findUnique({
    where: { id },
    select: { storedName: true, filename: true, mimeType: true },
  });
  if (!attachment) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = await readAttachment(attachment.storedName);
  } catch {
    // The row outlived its file — say so plainly rather than leaking a path.
    return NextResponse.json(
      { error: 'That file is missing from disk. Re-upload it.' },
      { status: 410 },
    );
  }

  // `inline` so a PDF or photo opens in the browser instead of downloading;
  // the filename is quoted for the Save As dialog.
  const safeName = attachment.filename.replace(/["\\\r\n]/g, '_');

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': attachment.mimeType,
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': `inline; filename="${safeName}"`,
      // Receipts are personal; keep them out of shared caches.
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
