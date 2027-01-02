import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypts plaintext with AES-256-GCM. Returns "ivHex:tagHex:ciphertextHex". With a `context` (for example the user and the
 * field) the value opens only with the same context.
 */
export function encrypt(plaintext: string, keyHex: string, context?: string): string {
  const key = Buffer.from(keyHex, 'hex');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  if (context !== undefined) cipher.setAAD(Buffer.from(context, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/** Decrypts a value produced by encrypt(). Throws if the tag, the context or the format is wrong. */
export function decrypt(stored: string, keyHex: string, context?: string): string {
  const parts = stored.split(':');
  if (parts.length !== 3) throw new Error('Invalid ciphertext format');
  const [iv, tag, ciphertext] = parts.map((hex) => Buffer.from(hex, 'hex')) as [Buffer, Buffer, Buffer];
  const decipher = createDecipheriv(ALGORITHM, Buffer.from(keyHex, 'hex'), iv, { authTagLength: TAG_BYTES });
  if (context !== undefined) decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
