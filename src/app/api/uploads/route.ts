import { NextResponse } from 'next/server';
import { UploadError, storePhoto } from '@/lib/uploads';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const formData = await request.formData();
  const files = formData.getAll('files').filter((f): f is File => f instanceof File);

  if (files.length === 0) {
    return NextResponse.json({ error: 'No files were uploaded.' }, { status: 400 });
  }
  if (files.length > 24) {
    return NextResponse.json(
      { error: 'Upload 24 photos at most per item.' },
      { status: 400 },
    );
  }

  const stored = [];
  const errors: string[] = [];

  // Store sequentially: a partial success is more useful than an all-or-nothing
  // failure when one photo in a batch is a HEIC the encoder chokes on.
  for (const file of files) {
    try {
      stored.push(await storePhoto(file));
    } catch (err) {
      errors.push(
        err instanceof UploadError
          ? err.message
          : `${file.name || 'A file'} failed to upload.`,
      );
    }
  }

  if (stored.length === 0) {
    return NextResponse.json({ error: errors.join(' ') }, { status: 400 });
  }

  return NextResponse.json({ photos: stored, errors });
}
