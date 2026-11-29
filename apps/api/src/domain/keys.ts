import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PUBLIC_KEY_PREFIX = 'mv_pk_live_';
const SECRET_KEY_PREFIX = 'mv_sk_live_';
const SESSION_TOKEN_PREFIX = 'mv_sess_';

const PUBLIC_KEY_REGEX = /^mv_pk_live_[0-9a-f]{32}$/;
const SECRET_KEY_REGEX = /^mv_sk_live_[0-9a-f]{32}$/;
const SESSION_TOKEN_REGEX = /^mv_sess_[0-9a-f]{48}$/;

export function generatePublicKey(): string {
  return `${PUBLIC_KEY_PREFIX}${randomBytes(16).toString('hex')}`;
}

export function generateSecretKey(): string {
  return `${SECRET_KEY_PREFIX}${randomBytes(16).toString('hex')}`;
}

export function generateSessionToken(): string {
  return `${SESSION_TOKEN_PREFIX}${randomBytes(24).toString('hex')}`;
}

export function hashSecretKey(secretKey: string): string {
  return createHash('sha256').update(secretKey, 'utf8').digest('hex');
}

export function maskSecretKey(secretKey: string): string {
  const suffix = secretKey.slice(-4);
  return `${SECRET_KEY_PREFIX}****${suffix}`;
}

export function isValidPublicKeyFormat(key: string): boolean {
  return PUBLIC_KEY_REGEX.test(key);
}

export function isValidSecretKeyFormat(key: string): boolean {
  return SECRET_KEY_REGEX.test(key);
}

export function isValidSessionTokenFormat(token: string): boolean {
  return SESSION_TOKEN_REGEX.test(token);
}

function deriveAesKey(masterSecret: string): Buffer {
  return createHash('sha256').update(masterSecret, 'utf8').digest();
}

export function encryptSecretKey(secretKey: string, masterSecret: string): string {
  const key = deriveAesKey(masterSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretKey, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecretKey(encryptedValue: string, masterSecret: string): string {
  if (!encryptedValue.startsWith('enc:v1:')) {
    throw new Error('Unsupported encrypted secret key format');
  }
  const parts = encryptedValue.split(':');
  if (parts.length !== 5) {
    throw new Error('Malformed encrypted secret key payload');
  }
  const [, , ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted secret key components');
  }
  const key = deriveAesKey(masterSecret);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
