import crypto from 'node:crypto';

/**
 * AES-256-GCM helpers for marketplace OAuth tokens.
 *
 * These live in a local SQLite file, so the threat model is "someone reads
 * dev.db" (a stray backup, a synced folder, a shared machine) — not a remote
 * attacker. Encrypting at rest means a leaked database file doesn't hand over
 * live eBay credentials. It is not a substitute for a real secrets manager if
 * you ever deploy this multi-user.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

function key(): Buffer {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      'APP_SECRET is missing or too short. Set it in .env (openssl rand -base64 32) ' +
        'before connecting a marketplace account.',
    );
  }
  // Derive a fixed-length key so APP_SECRET can be any length/format.
  return crypto.createHash('sha256').update(secret).digest();
}

/** Returns `iv.ciphertext.authTag`, all base64url. */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, enc, tag].map((b) => b.toString('base64url')).join('.');
}

export function decryptSecret(payload: string): string {
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted value.');
  }
  const [iv, enc, tag] = parts.map((p) => Buffer.from(p, 'base64url'));
  const decipher = crypto.createDecipheriv(ALGORITHM, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/**
 * Decrypt without throwing. A rotated APP_SECRET makes every stored token
 * undecryptable; callers treat `null` as "reconnect this marketplace".
 */
export function tryDecryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    return decryptSecret(payload);
  } catch {
    return null;
  }
}
