import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/domain/errors.js';
import {
  canonicalizeTransform,
  computeAssetVariantHash,
  parseTransformParams,
  parseTransformUrl,
  resolveTransform,
} from '../../src/domain/transform.js';

describe('domain/transform', () => {
  describe('parseTransformUrl', () => {
    it('parses transformation URLs with nested asset paths', () => {
      const parsed = parseTransformUrl('/mv_pk_live_1234/tr:w-800,h-600,c-fill,q-90,f-webp/users/42/avatar.png');

      expect(parsed.publicKey).toBe('mv_pk_live_1234');
      expect(parsed.hasTransform).toBe(true);
      expect(parsed.rawTransform).toBe('w-800,h-600,c-fill,q-90,f-webp');
      expect(parsed.assetPath).toBe('users/42/avatar.png');
      expect(parsed.params).toMatchObject({
        w: 800,
        h: 600,
        c: 'fill',
        q: 90,
        f: 'webp',
      });
    });

    it('parses untransformed URLs', () => {
      const parsed = parseTransformUrl('/mv_pk_live_1234/branding/logo.png');

      expect(parsed.publicKey).toBe('mv_pk_live_1234');
      expect(parsed.hasTransform).toBe(false);
      expect(parsed.rawTransform).toBeNull();
      expect(parsed.assetPath).toBe('branding/logo.png');
    });

    it('rejects path traversal segments', () => {
      expect(() => parseTransformUrl('/mv_pk_live_1234/tr:w-200/../etc/passwd')).toThrow(
        ValidationError,
      );
    });
  });

  describe('parseTransformParams', () => {
    it('clamps width, height, and quality within bounds', () => {
      const parsed = parseTransformParams('w-9999,h-0,q-250,c-attention');
      expect(parsed.w).toBe(4096);
      expect(parsed.h).toBe(1);
      expect(parsed.q).toBe(100);
      expect(parsed.c).toBe('attention');
      expect(parsed.f).toBe('auto');
    });

    it('parses w-auto and preset names containing hyphens', () => {
      const parsed = parseTransformParams('w-auto,p-hero-banner-lg');
      expect(parsed.w).toBe('auto');
      expect(parsed.p).toBe('hero-banner-lg');
    });

    it('rejects unknown or malformed parameters', () => {
      expect(() => parseTransformParams('x-100')).toThrow(ValidationError);
      expect(() => parseTransformParams('c-stretch')).toThrow(ValidationError);
      expect(() => parseTransformParams('f-bmp')).toThrow(ValidationError);
      expect(() => parseTransformParams('w-abc')).toThrow(ValidationError);
      expect(() => parseTransformParams('w-100,,h-100')).toThrow(ValidationError);
    });
  });

  describe('device-aware w-auto & Save-Data resolution', () => {
    it('uses Sec-CH-Viewport-Width and Sec-CH-DPR and snaps upward to CDN buckets', () => {
      const parsed = parseTransformParams('w-auto');
      const resolved = resolveTransform(parsed, {
        'Sec-CH-Viewport-Width': '390',
        'Sec-CH-DPR': '2',
        Accept: 'image/webp,*/*',
      });

      // 390 * 2 = 780 -> snaps upward to 1024
      expect(resolved.w).toBe(1024);
      expect(resolved.f).toBe('webp');
      expect(resolved.q).toBe(80);
    });

    it('clamps DPR to max 3 and caps snapped bucket at 1920', () => {
      const parsed = parseTransformParams('w-auto');
      const resolved = resolveTransform(parsed, {
        'Sec-CH-Viewport-Width': '1000',
        'Sec-CH-DPR': '4',
      });

      // 1000 * 3 (clamped) = 3000 -> capped at 1920 bucket
      expect(resolved.w).toBe(1920);
    });

    it('falls back to User-Agent device detection when Client Hints are absent', () => {
      const parsed = parseTransformParams('w-auto');

      const mobile = resolveTransform(parsed, {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
      });
      expect(mobile.w).toBe(480);

      const tablet = resolveTransform(parsed, {
        'User-Agent': 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      });
      // 820 snaps upward to 1024
      expect(tablet.w).toBe(1024);

      const desktop = resolveTransform(parsed, {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0',
      });
      // 1440 snaps upward to 1600
      expect(desktop.w).toBe(1600);
    });

    it('caps quality at 65 and prefers avif when Save-Data: on is present', () => {
      const parsed = parseTransformParams('w-auto,q-95,f-auto');
      const resolved = resolveTransform(parsed, {
        'Sec-CH-Viewport-Width': '320',
        'Save-Data': 'on',
      });

      expect(resolved.w).toBe(360);
      expect(resolved.q).toBe(65);
      expect(resolved.f).toBe('avif');
    });
  });

  describe('Accept format negotiation & presets', () => {
    it('negotiates avif -> webp -> jpeg fallback when f-auto is active', () => {
      const parsed = parseTransformParams('w-400,f-auto');

      expect(resolveTransform(parsed, { accept: 'image/avif,image/webp,*/*' }).f).toBe('avif');
      expect(resolveTransform(parsed, { accept: 'image/webp,image/png,*/*' }).f).toBe('webp');
      expect(resolveTransform(parsed, { accept: 'image/png,*/*' }).f).toBe('jpeg');
      expect(resolveTransform(parsed, {}).f).toBe('jpeg');
    });

    it('respects explicit output format regardless of Accept header', () => {
      const parsed = parseTransformParams('w-400,f-png');
      expect(resolveTransform(parsed, { accept: 'image/avif,image/webp' }).f).toBe('png');
    });

    it('expands named presets and rejects unknown presets', () => {
      const presets = {
        avatar: { w: 256, h: 256, c: 'attention' as const, q: 85, f: 'auto' as const },
      };

      const parsed = parseTransformParams('p-avatar,w-999');
      const resolved = resolveTransform(parsed, { accept: 'image/webp' }, presets);
      expect(resolved).toEqual({
        w: 256,
        h: 256,
        c: 'attention',
        q: 85,
        f: 'webp',
      });

      expect(() =>
        resolveTransform(parseTransformParams('p-missing'), {}, presets),
      ).toThrow(ValidationError);
    });
  });

  describe('canonicalizer & variant hash', () => {
    it('sorts parameters alphabetically and generates deterministic hashes', () => {
      const headers = { accept: 'image/avif' };
      const orderA = resolveTransform(parseTransformParams('w-800,q-80,f-auto,h-600,c-fill'), headers);
      const orderB = resolveTransform(parseTransformParams('c-fill,h-600,w-800,f-avif,q-80'), {});

      const canonA = canonicalizeTransform(orderA);
      const canonB = canonicalizeTransform(orderB);

      expect(canonA.canonical).toBe('c-fill,f-avif,h-600,q-80,w-800');
      expect(canonB.canonical).toBe('c-fill,f-avif,h-600,q-80,w-800');
      expect(canonA.paramsHash).toBe(canonB.paramsHash);

      const hashA = computeAssetVariantHash('folder/photo.jpg', canonA.canonical);
      const hashB = computeAssetVariantHash('folder/photo.jpg', canonB.canonical);
      const hashOtherAsset = computeAssetVariantHash('other/photo.jpg', canonA.canonical);

      expect(hashA).toBe(hashB);
      expect(hashA).not.toBe(hashOtherAsset);
    });
  });
});
