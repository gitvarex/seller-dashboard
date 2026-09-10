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

/**
 * Photos are stored large because marketplaces want them that way — eBay's
 * zoom wants ~1600px on the long edge. Vision models do not: Gemini tiles an
 * image into 768px squares and charges tokens per tile, so a 1600px photo
 * costs ~6 tiles where a 1024px one costs 2, and every byte is uploaded
 * base64-encoded (a third larger again) on each call.
 *
 * So the listing copy and the model copy are deliberately different sizes.
 * 1024 is the compromise: small enough to cut the payload ~86% and the image
 * tokens ~3x, large enough that a size tag or model number is still legible,
 * which is the whole point of the identification.
 */
const AI_MAX_EDGE = Number(process.env.AI_PHOTO_MAX_EDGE) || 1024;
const AI_QUALITY = Number(process.env.AI_PHOTO_QUALITY) || 80;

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

/** Resolve a stored photo's URL to a path inside the uploads directory. */
function resolveStoredPath(url: string): string {
  const filename = path.basename(url);
  // Never let a caller-supplied URL escape the uploads directory.
  const full = path.join(UPLOAD_DIR, filename);
  if (!full.startsWith(UPLOAD_DIR)) {
    throw new UploadError('Invalid photo path.');
  }
  return full;
}

/** Read a stored photo back off disk at full stored size. */
export async function readStoredPhoto(url: string): Promise<Buffer> {
  return fs.readFile(resolveStoredPath(url));
}

/**
 * Read a stored photo downscaled for a vision model.
 *
 * Done on demand rather than cached to disk: the resize costs tens of
 * milliseconds against a model call measured in tens of seconds, and a cache
 * here would be a second copy of every photo to keep in step and clean up.
 *
 * Falls back to the stored bytes if the re-encode fails, since a slightly
 * expensive generation beats a failed one.
 */
export async function readPhotoForAi(url: string): Promise<Buffer> {
  const stored = await fs.readFile(resolveStoredPath(url));
  try {
    return await sharp(stored)
      .resize({
        width: AI_MAX_EDGE,
        height: AI_MAX_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: AI_QUALITY, mozjpeg: true })
      .toBuffer();
  } catch {
    return stored;
  }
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
