import { createHmac, timingSafeEqual } from 'node:crypto';
import { SignatureExpiredError, SignatureInvalidError } from './errors.js';

export interface SignUrlInput {
  secretKey: string;
  path: string;
  exp: number;
}

export interface VerifyUrlInput {
  secretKey: string;
  path: string;
  exp?: string | number;
  sig?: string;
  nowSeconds?: number;
}

export type VerifyUrlResult =
  | { valid: true }
  | { valid: false; reason: 'missing' | 'malformed' | 'expired' | 'mismatch' };

const HEX_64_REGEX = /^[0-9a-f]{64}$/i;

export function normalizeSigningPath(path: string): string {
  const trimmed = path.trim();
  const withoutQuery = trimmed.split('?')[0] ?? trimmed;
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

export function buildSignaturePayload(path: string, exp: number): string {
  return `${normalizeSigningPath(path)}?exp=${exp}`;
}

export function createUrlSignature({ secretKey, path, exp }: SignUrlInput): string {
  if (!Number.isInteger(exp) || exp <= 0) {
    throw new SignatureInvalidError('Expiration timestamp must be a positive integer');
  }
  const payload = buildSignaturePayload(path, exp);
  return createHmac('sha256', secretKey).update(payload, 'utf8').digest('hex');
}

export function verifyUrlSignature({
  secretKey,
  path,
  exp,
  sig,
  nowSeconds = Math.floor(Date.now() / 1000),
}: VerifyUrlInput): VerifyUrlResult {
  if (exp === undefined || exp === '' || !sig) {
    return { valid: false, reason: 'missing' };
  }

  const parsedExp = typeof exp === 'number' ? exp : Number(exp);
  if (!Number.isInteger(parsedExp) || parsedExp <= 0) {
    return { valid: false, reason: 'malformed' };
  }

  if (!HEX_64_REGEX.test(sig)) {
    return { valid: false, reason: 'malformed' };
  }

  if (parsedExp < nowSeconds) {
    return { valid: false, reason: 'expired' };
  }

  const expectedHex = createUrlSignature({ secretKey, path, exp: parsedExp });
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(sig.toLowerCase(), 'hex');

  if (expectedBuf.length !== providedBuf.length) {
    return { valid: false, reason: 'mismatch' };
  }

  if (!timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false, reason: 'mismatch' };
  }

  return { valid: true };
}

export function assertValidUrlSignature(input: VerifyUrlInput): void {
  const result = verifyUrlSignature(input);
  if (result.valid) {
    return;
  }
  if (result.reason === 'expired') {
    throw new SignatureExpiredError();
  }
  if (result.reason === 'missing') {
    throw new SignatureInvalidError('Missing required URL signature parameters (exp, sig)');
  }
  throw new SignatureInvalidError();
}
