import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export { ATTACHMENT_KINDS, ATTACHMENT_KIND_LABELS, formatBytes } from './attachment-kinds';
export type { AttachmentKind } from './attachment-kinds';

/**
 * Receipt and invoice storage.
 *
 * Deliberately not `public/uploads`, where listing photos live. A photo is
 * meant to be fetched by strangers — marketplaces pull them by URL. A receipt
 * is the opposite: it carries a name, an address, an order number, often the
 * last four of a card. Those files sit outside the web root and are served
 * through a route, so nothing is exposed by guessing a filename.
 *
 * Originals are stored byte-for-byte, unlike photos, which get re-encoded.
 * A receipt is evidence; re-compressing it would weaken the thing it is for.
 */

const ATTACHMENT_DIR = path.join(process.cwd(), 'private', 'attachments');
const MAX_BYTES = 25 * 1024 * 1024;

/** What an invoice or receipt actually arrives as. */
const ALLOWED_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
};

export class AttachmentError extends Error {}

export interface StoredAttachment {
  storedName: string;
  filename: string;
  mimeType: string;
  bytes: number;
}

/** Keep the seller's own filename readable, without trusting a byte of it. */
function safeDisplayName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return base.slice(0, 180) || 'document';
}

export async function storeAttachment(file: File): Promise<StoredAttachment> {
  const extension = ALLOWED_TYPES[file.type];
  if (!extension) {
    throw new AttachmentError(
      `${file.name || 'That file'} is a ${file.type || 'unknown type'} — ` +
        'attach a PDF or a photo of the receipt.',
    );
  }
  if (file.size === 0) {
    throw new AttachmentError(`${file.name || 'That file'} is empty.`);
  }
  if (file.size > MAX_BYTES) {
    throw new AttachmentError(
      `${file.name || 'That file'} is ${(file.size / 1024 / 1024).toFixed(1)}MB. ` +
        'The limit is 25MB.',
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  await fs.mkdir(ATTACHMENT_DIR, { recursive: true });
  const storedName = `${randomUUID()}.${extension}`;
  await fs.writeFile(path.join(ATTACHMENT_DIR, storedName), bytes);

  return {
    storedName,
    filename: safeDisplayName(file.name),
    mimeType: file.type,
    bytes: bytes.byteLength,
  };
}

/** Resolve a stored name to a path, refusing anything that climbs out. */
function resolveStoredPath(storedName: string): string {
  const full = path.join(ATTACHMENT_DIR, path.basename(storedName));
  if (!full.startsWith(ATTACHMENT_DIR)) {
    throw new AttachmentError('Invalid attachment path.');
  }
  return full;
}

export async function readAttachment(storedName: string): Promise<Buffer> {
  return fs.readFile(resolveStoredPath(storedName));
}

export async function deleteAttachment(storedName: string): Promise<void> {
  try {
    await fs.unlink(resolveStoredPath(storedName));
  } catch {
    // A missing file is the desired end state.
  }
}

