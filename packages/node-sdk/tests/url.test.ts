import { describe, expect, it } from 'vitest';
import {
  assertValidUrlSignature,
  verifyUrlSignature,
} from '../../../apps/api/src/domain/signing.js';
import { MediaVault } from '../src/client.js';
import { MediaVaultError } from '../src/errors.js';

const PUBLIC_KEY = 'mv_pk_live_0123456789abcdef0123456789abcdef';
const SECRET_KEY = 'mv_sk_live_fedcba9876543210fedcba9876543210';

describe('MediaVault client & URL builder', () => {
  it('validates keys and derives apiBaseUrl from cdnBaseUrl', () => {
    const mv = new MediaVault({
      publicKey: PUBLIC_KEY,
      secretKey: SECRET_KEY,
      cdnBaseUrl: 'https://cdn.mediavault.dev/cdn///',
    });

    expect(mv.cdnBaseUrl).toBe('https://cdn.mediavault.dev/cdn');
    expect(mv.apiBaseUrl).toBe('https://cdn.mediavault.dev/v1');

    const customApi = new MediaVault({
      publicKey: PUBLIC_KEY,
      cdnBaseUrl: 'http://localhost:4000/cdn/',
      apiBaseUrl: 'http://localhost:4001/v1///',
    });
    expect(customApi.apiBaseUrl).toBe('http://localhost:4001/v1');

    expect(
      () => new MediaVault({ publicKey: 'bad_pk', cdnBaseUrl: 'https://cdn.mediavault.dev' }),
    ).toThrow(MediaVaultError);

    expect(
      () =>
        new MediaVault({
          publicKey: PUBLIC_KEY,
          secretKey: 'bad_sk',
          cdnBaseUrl: 'https://cdn.mediavault.dev',
        }),
    ).toThrow(MediaVaultError);
  });

  it('builds canonical transform URLs in alphabetical key order and normalizes paths', () => {
    const mv = new MediaVault({
      publicKey: PUBLIC_KEY,
      cdnBaseUrl: 'http://localhost:4000/cdn/',
    });

    const transformed = mv.url({
      path: '///users//42/avatar.jpg',
      transforms: {
        width: 800,
        quality: 85,
        format: 'avif',
        height: 600,
        crop: 'attention',
        preset: 'avatar',
      },
    });

    expect(transformed).toBe(
      `http://localhost:4000/cdn/${PUBLIC_KEY}/tr:c-attention,f-avif,h-600,p-avatar,q-85,w-800/users/42/avatar.jpg`,
    );

    const autoWidth = mv.url({
      path: 'hero.png',
      transforms: { width: 'auto', format: 'auto' },
    });
    expect(autoWidth).toBe(
      `http://localhost:4000/cdn/${PUBLIC_KEY}/tr:f-auto,w-auto/hero.png`,
    );

    const untransformed = mv.url({ path: '/branding//logo.svg' });
    expect(untransformed).toBe(`http://localhost:4000/cdn/${PUBLIC_KEY}/branding/logo.svg`);
  });

  it('signs transformed and untransformed URLs compatible with apps/api/src/domain/signing.ts', () => {
    const mv = new MediaVault({
      publicKey: PUBLIC_KEY,
      secretKey: SECRET_KEY,
      cdnBaseUrl: 'http://localhost:4000/cdn',
    });

    const signedTransformed = mv.url({
      path: 'photos/sunset.jpg',
      transforms: { width: 1024, crop: 'fill', format: 'webp' },
      signed: true,
      expiresInSeconds: 600,
    });

    const parsedTr = new URL(signedTransformed);
    const trSigningPath = parsedTr.pathname.replace(/^\/cdn/, '');
    const trExp = parsedTr.searchParams.get('exp') ?? undefined;
    const trSig = parsedTr.searchParams.get('sig') ?? undefined;

    expect(
      verifyUrlSignature({
        secretKey: SECRET_KEY,
        path: trSigningPath,
        exp: trExp,
        sig: trSig,
      }),
    ).toEqual({ valid: true });
    expect(() =>
      assertValidUrlSignature({
        secretKey: SECRET_KEY,
        path: trSigningPath,
        exp: trExp,
        sig: trSig,
      }),
    ).not.toThrow();

    const signedRaw = mv.url({
      path: '/docs/manual.pdf',
      expiresInSeconds: 120,
    });
    const parsedRaw = new URL(signedRaw);
    expect(
      verifyUrlSignature({
        secretKey: SECRET_KEY,
        path: parsedRaw.pathname.replace(/^\/cdn/, ''),
        exp: parsedRaw.searchParams.get('exp') ?? undefined,
        sig: parsedRaw.searchParams.get('sig') ?? undefined,
      }),
    ).toEqual({ valid: true });
  });

  it('throws MediaVaultError when signing without secretKey', () => {
    const mv = new MediaVault({
      publicKey: PUBLIC_KEY,
      cdnBaseUrl: 'https://cdn.mediavault.dev',
    });

    expect(() => mv.url({ path: 'photo.jpg', signed: true })).toThrow(MediaVaultError);
  });

  it('generates responsive src, srcSet, and sizes with maxWidth filtering', () => {
    const mv = new MediaVault({
      publicKey: PUBLIC_KEY,
      secretKey: SECRET_KEY,
      cdnBaseUrl: 'https://cdn.mediavault.dev/cdn',
    });

    const responsive = mv.getResponsiveSources({
      path: 'gallery/mountain.jpg',
      maxWidth: 800,
      sizes: '(max-width: 768px) 100vw, 50vw',
      transforms: { crop: 'cover', format: 'auto', quality: 80 },
    });

    expect(responsive.sizes).toBe('(max-width: 768px) 100vw, 50vw');
    expect(responsive.src).toBe(
      `https://cdn.mediavault.dev/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-768/gallery/mountain.jpg`,
    );

    const parts = responsive.srcSet.split(', ');
    expect(parts).toEqual([
      `https://cdn.mediavault.dev/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-360/gallery/mountain.jpg 360w`,
      `https://cdn.mediavault.dev/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-480/gallery/mountain.jpg 480w`,
      `https://cdn.mediavault.dev/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-640/gallery/mountain.jpg 640w`,
      `https://cdn.mediavault.dev/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-768/gallery/mountain.jpg 768w`,
    ]);
  });
});
