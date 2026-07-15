import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const SALT_LENGTH = 32;
const KEY_LENGTH = 32;
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_DIGEST = 'sha256';
const ENCODING: BufferEncoding = 'hex';

function deriveKey(secret: string, salt: Buffer): Buffer {
  return crypto.pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, KEY_LENGTH, PBKDF2_DIGEST);
}

/**
 * Encrypts plaintext using AES-256-GCM.
 * Output format (hex): salt(32) + iv(16) + tag(16) + ciphertext
 */
export function encrypt(plaintext: string, secret: string): string {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = deriveKey(secret, salt);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([salt, iv, tag, encrypted]).toString(ENCODING);
}

/**
 * Decrypts a hex-encoded payload produced by `encrypt`.
 * Throws if the payload is tampered or the key is wrong.
 */
export function decrypt(payload: string, secret: string): string {
  const buf = Buffer.from(payload, ENCODING);

  const salt = buf.subarray(0, SALT_LENGTH);
  const iv = buf.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
  const tag = buf.subarray(SALT_LENGTH + IV_LENGTH, SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
  const ciphertext = buf.subarray(SALT_LENGTH + IV_LENGTH + TAG_LENGTH);

  const key = deriveKey(secret, salt);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Verifies a file's SHA-256 or SHA-512 checksum.
 */
export function verifyFileChecksum(
  fileBuffer: Buffer,
  expectedChecksum: string,
  algorithm: 'sha256' | 'sha512' = 'sha256',
): boolean {
  const actual = crypto.createHash(algorithm).update(fileBuffer).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expectedChecksum, 'hex'));
}

/**
 * Generates a cryptographically random hex string of `byteLength` bytes.
 */
export function randomHex(byteLength = 16): string {
  return crypto.randomBytes(byteLength).toString('hex');
}
