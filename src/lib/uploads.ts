import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp, { type OutputInfo, type Sharp } from 'sharp';

/**
 * Photo storage.
 *
 * Files land in public/uploads so Next serves them statically and marketplaces
 * can fetch them by URL. Everything is re-encoded through sharp: it strips EXIF
 * (which carries GPS coordinates from phone cameras — you do not want your home
 * address embedded in a public listing photo), normalizes orientation, and caps
 * the dimensions so a 12MP original doesn't get pushed to five marketplaces.
 */

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
const MAX_EDGE = 1600;
const MAX_BYTES = 15 * 1024 * 1024;

const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
]);

export interface StoredPhoto {
  url: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
}

export class UploadError extends Error {}

export async function storePhoto(file: File): Promise<StoredPhoto> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new UploadError(
      `${file.name || 'That file'} is a ${file.type || 'unknown'} — upload a JPEG, PNG, WebP, HEIC, or AVIF image.`,
    );
  }
  if (file.size > MAX_BYTES) {
    throw new UploadError(
      `${file.name || 'That file'} is ${(file.size / 1024 / 1024).toFixed(1)}MB. The limit is 15MB.`,
    );
  }

  const input = Buffer.from(await file.arrayBuffer());

  let pipeline: Sharp;
  try {
    pipeline = sharp(input, { failOn: 'error' })
      // .rotate() with no argument applies the EXIF orientation, then the
      // stripped output is upright without the tag.
      .rotate()
      .resize({
        width: MAX_EDGE,
        height: MAX_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      });
  } catch {
    throw new UploadError(`${file.name || 'That file'} could not be read as an image.`);
  }

  let output: Buffer;
  let info: OutputInfo;
  try {
    const result = await pipeline
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    output = result.data;
    info = result.info;
  } catch (err) {
    throw new UploadError(
      `${file.name || 'That file'} could not be processed: ${
        err instanceof Error ? err.message : 'unknown error'
      }`,
    );
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const filename = `${randomUUID()}.jpg`;
  await fs.writeFile(path.join(UPLOAD_DIR, filename), output);

  return {
    url: `/uploads/${filename}`,
    filename,
    mimeType: 'image/jpeg',
    width: info.width,
    height: info.height,
    bytes: output.byteLength,
  };
}

/** Read a stored photo back off disk, for handing to the AI model. */
export async function readStoredPhoto(url: string): Promise<Buffer> {
  const filename = path.basename(url);
  // Never let a caller-supplied URL escape the uploads directory.
  const full = path.join(UPLOAD_DIR, filename);
  if (!full.startsWith(UPLOAD_DIR)) {
    throw new UploadError('Invalid photo path.');
  }
  return fs.readFile(full);
}

export async function deleteStoredPhoto(url: string): Promise<void> {
  try {
    const filename = path.basename(url);
    const full = path.join(UPLOAD_DIR, filename);
    if (full.startsWith(UPLOAD_DIR)) await fs.unlink(full);
  } catch {
    // A missing file is the desired end state.
  }
}
