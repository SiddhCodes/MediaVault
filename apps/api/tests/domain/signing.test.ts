import { describe, expect, it } from 'vitest';
import { SignatureExpiredError, SignatureInvalidError } from '../../src/domain/errors.js';
import {
  assertValidUrlSignature,
  createUrlSignature,
  verifyUrlSignature,
} from '../../src/domain/signing.js';

describe('domain/signing', () => {
  const secretKey = 'mv_sk_live_0123456789abcdef0123456789abcdef';
  const path = '/mv_pk_live_abcdef0123456789abcdef0123456789/tr:w-800,c-fill/photos/sunset.jpg';

  it('verifies a valid unexpired HMAC-SHA256 signature', () => {
    const now = 1_700_000_000;
    const exp = now + 300;
    const sig = createUrlSignature({ secretKey, path, exp });

    expect(verifyUrlSignature({ secretKey, path, exp, sig, nowSeconds: now })).toEqual({
      valid: true,
    });
    expect(() =>
      assertValidUrlSignature({ secretKey, path, exp: String(exp), sig, nowSeconds: now }),
    ).not.toThrow();
  });

  it('rejects expired timestamps', () => {
    const now = 1_700_000_000;
    const exp = now - 1;
    const sig = createUrlSignature({ secretKey, path, exp });

    expect(verifyUrlSignature({ secretKey, path, exp, sig, nowSeconds: now })).toEqual({
      valid: false,
      reason: 'expired',
    });
    expect(() =>
      assertValidUrlSignature({ secretKey, path, exp, sig, nowSeconds: now }),
    ).toThrow(SignatureExpiredError);
  });

  it('rejects tampered asset path or transformation parameters', () => {
    const now = 1_700_000_000;
    const exp = now + 300;
    const sig = createUrlSignature({ secretKey, path, exp });

    const tamperedPath =
      '/mv_pk_live_abcdef0123456789abcdef0123456789/tr:w-800,c-fill/photos/other.jpg';
    const tamperedParams =
      '/mv_pk_live_abcdef0123456789abcdef0123456789/tr:w-1200,c-fill/photos/sunset.jpg';

    expect(verifyUrlSignature({ secretKey, path: tamperedPath, exp, sig, nowSeconds: now })).toEqual(
      { valid: false, reason: 'mismatch' },
    );
    expect(
      verifyUrlSignature({ secretKey, path: tamperedParams, exp, sig, nowSeconds: now }),
    ).toEqual({ valid: false, reason: 'mismatch' });

    expect(() =>
      assertValidUrlSignature({ secretKey, path: tamperedParams, exp, sig, nowSeconds: now }),
    ).toThrow(SignatureInvalidError);
  });

  it('rejects tampered expiration, wrong secret, missing, or malformed signatures', () => {
    const now = 1_700_000_000;
    const exp = now + 300;
    const sig = createUrlSignature({ secretKey, path, exp });

    expect(
      verifyUrlSignature({ secretKey, path, exp: exp + 60, sig, nowSeconds: now }),
    ).toEqual({ valid: false, reason: 'mismatch' });

    expect(
      verifyUrlSignature({
        secretKey: 'mv_sk_live_ffffffffffffffffffffffffffffffff',
        path,
        exp,
        sig,
        nowSeconds: now,
      }),
    ).toEqual({ valid: false, reason: 'mismatch' });

    expect(verifyUrlSignature({ secretKey, path, exp: undefined, sig, nowSeconds: now })).toEqual({
      valid: false,
      reason: 'missing',
    });

    expect(
      verifyUrlSignature({ secretKey, path, exp, sig: 'not-valid-hex', nowSeconds: now }),
    ).toEqual({ valid: false, reason: 'malformed' });
  });
});
