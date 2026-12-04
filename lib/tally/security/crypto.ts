/**
 * WebCrypto helpers for Security Control and TallyVault (no dependencies).
 *
 *  · Passwords of Security Control users: PBKDF2-HMAC-SHA256, PASSWORD_ITERATIONS rounds,
 *    a random 16-byte salt per password. Only the derived hash and the salt are stored.
 *  · TallyVault: the AES-GCM-256 key is derived with PBKDF2-HMAC-SHA256 (VAULT_ITERATIONS) from
 *    the vault password; the salt is bound to the company (`tallyvault:v1:<company id>`, a random
 *    UUID), so the same password gives a different key for every company. Every record is
 *    encrypted on its own with a fresh 96-bit IV, and the record's id, kind and company are
 *    authenticated as additional data (a ciphertext cannot be moved to another record).
 *
 * Nothing here logs or keeps a password.
 */

/** PBKDF2 rounds for user passwords (OWASP 2023 guidance for PBKDF2-HMAC-SHA256). */
export const PASSWORD_ITERATIONS = 600_000;
/** PBKDF2 rounds for the TallyVault key (envelope version 1). */
export const VAULT_ITERATIONS = 600_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('This browser cannot encrypt (WebCrypto is unavailable). Open the books over https.');
  }
  return c.subtle;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text) as Uint8Array<ArrayBuffer>;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Compare two strings without an early exit (no timing hint about how much matched). */
export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/* ------------------------------------------------------------ passwords */

export interface PasswordHash {
  /** base64 of the 32-byte PBKDF2 output. */
  hash: string;
  /** base64 of the random salt. */
  salt: string;
  iterations: number;
}

export async function hashPassword(
  password: string,
  opts: { salt?: Uint8Array<ArrayBuffer>; iterations?: number } = {},
): Promise<PasswordHash> {
  const salt = opts.salt ?? randomBytes(16);
  const iterations = opts.iterations ?? PASSWORD_ITERATIONS;
  const base = await subtle().importKey('raw', utf8(password.normalize('NFC')), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  return { hash: toBase64(new Uint8Array(bits)), salt: toBase64(salt), iterations };
}

/** True when `password` matches a stored hash (hash + salt + iterations). */
export async function verifyPassword(
  password: string,
  stored: { passwordHash: string; salt: string; iterations?: number },
): Promise<boolean> {
  if (!stored.passwordHash || !stored.salt) return false;
  let salt: Uint8Array<ArrayBuffer>;
  try {
    salt = fromBase64(stored.salt);
  } catch {
    return false;
  }
  const { hash } = await hashPassword(password, {
    salt,
    iterations: stored.iterations ?? PASSWORD_ITERATIONS,
  });
  return constantTimeEqual(hash, stored.passwordHash);
}

/* ------------------------------------------------------------ TallyVault */

/** What an encrypted record's `data` holds (in IndexedDB, in backups and in the cloud). */
export interface Envelope {
  /** Envelope version: 1 = PBKDF2-SHA256 (VAULT_ITERATIONS) + AES-GCM-256. */
  v: 1;
  /** base64 96-bit IV. */
  iv: string;
  /** base64 ciphertext + 128-bit tag. */
  ct: string;
}

export function isEnvelope(data: unknown): data is Envelope {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return d.v === 1 && typeof d.iv === 'string' && typeof d.ct === 'string' && Object.keys(d).length === 3;
}

export function vaultSalt(companyId: string): Uint8Array<ArrayBuffer> {
  return utf8(`tallyvault:v1:${companyId}`);
}

/** AES-GCM-256 key of a company's TallyVault (non-extractable). */
export async function deriveVaultKey(
  password: string,
  companyId: string,
  iterations = VAULT_ITERATIONS,
): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', utf8(password.normalize('NFC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: vaultSalt(companyId), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Additional data that ties a ciphertext to its record. */
export function recordAad(companyId: string, kind: string, id: string): string {
  return `${companyId}|${kind}|${id}`;
}

export async function encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<Envelope> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: 128 },
    key,
    utf8(JSON.stringify(value ?? null)),
  );
  return { v: 1, iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

/** Throws when the key is wrong or the envelope was tampered with. */
export async function decryptJson<T = unknown>(key: CryptoKey, env: Envelope, aad: string): Promise<T> {
  const plain = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64(env.iv), additionalData: utf8(aad), tagLength: 128 },
    key,
    fromBase64(env.ct),
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

/** Run `fn` over items with at most `limit` in flight (keeps 20k WebCrypto calls from piling up). */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (x: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
