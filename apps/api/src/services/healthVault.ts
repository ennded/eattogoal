import { createHmac } from 'node:crypto';
import mongoose from 'mongoose';
import { ApiError } from '../middleware/errorHandler.js';
import { decrypt, encrypt } from './encryption.js';

// The only place that encrypts and opens body and health data. profile/profileStore.ts and planner/builtWith.ts use it.
// A sealed value is "v<key version>:iv:tag:ciphertext". It opens only with its own key version and its own context (the
// user and the field), so a value that was copied to another user or field does not open.

const { EJSON } = mongoose.mongo.BSON;

interface Keys {
  /** New values are sealed with this version. */
  current: number;
  /** Version -> 64 hex characters. An old version stays here until nothing is sealed with it any more. */
  byVersion: Readonly<Record<number, string>>;
}
let keys: Keys | undefined;

/** HEALTH_ENCRYPTION_KEY is version 1. A new key later becomes version 2, next to the old one. */
export const KEY_VERSION = 1;

/** Called once at the start, by createApp and by the scripts that need it. */
export function setHealthKeys(byVersion: Keys['byVersion'], current = KEY_VERSION): void {
  if (!byVersion[current]) throw new Error('The current health key is missing');
  for (const key of Object.values(byVersion)) if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('A health key must be 64 hex characters');
  keys = { current, byVersion };
}

/** For scripts: takes the key from the environment. The error never shows the value. */
export function useHealthKeyOfEnv(source: NodeJS.ProcessEnv = process.env): string {
  const key = source.HEALTH_ENCRYPTION_KEY;
  if (!key || !/^[0-9a-f]{64}$/i.test(key)) throw new Error('HEALTH_ENCRYPTION_KEY is missing, or is not 64 hex characters');
  setHealthKeys({ [KEY_VERSION]: key });
  return key;
}

function currentKeys(): Keys {
  if (!keys) throw new Error('The health key is not set');
  return keys;
}

/**
 * Shows if two places use the same key. A one-way keyed hash, made only for this: nobody can get the key, or a part of it,
 * from it.
 */
export function keyFingerprint(keyHex: string): string {
  return createHmac('sha256', Buffer.from(keyHex, 'hex')).update('eat2goal health key fingerprint').digest('hex').slice(0, 8);
}

/** A wrong key, a damaged or missing value, or one that belongs to someone else. Says nothing about the value. */
export const unreadable = () =>
  new ApiError(500, 'PROFILE_UNREADABLE', "We can't open your saved answers right now. Nothing was changed. Please try again.");

/** `padTo`: the text is filled up to a multiple of this many bytes, because "true" and "false" have different lengths. */
export function seal(value: unknown, context: string, padTo: number): string {
  const { current, byVersion } = currentKeys();
  const text = EJSON.stringify({ v: value ?? null });
  const bytes = Buffer.byteLength(text, 'utf8');
  const padded = text + ' '.repeat(Math.ceil(bytes / padTo) * padTo - bytes);
  return `v${current}:${encrypt(padded, byVersion[current]!, `${context}|v${current}`)}`;
}

/** The value, or null when it was sealed empty. Throws PROFILE_UNREADABLE. */
export function open(sealed: unknown, context: string): unknown {
  const { byVersion } = currentKeys();
  const [, version, rest] = (typeof sealed === 'string' && /^v(\d{1,4}):(.+)$/.exec(sealed)) || [];
  const key = byVersion[Number(version)];
  if (!key || !rest) throw unreadable();
  try {
    return (EJSON.parse(decrypt(rest, key, `${context}|v${Number(version)}`)) as { v: unknown }).v;
  } catch {
    // The real error stays here: it could repeat a part of the value.
    throw unreadable();
  }
}
