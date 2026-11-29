import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  MediaImage,
  MediaVaultProvider,
  buildMediaUrl,
  canonicalizeTransformParams,
  getResponsiveWidths,
  useMediaVault,
} from '../src/index.js';

const PUBLIC_KEY = 'mv_pk_live_0123456789abcdef0123456789abcdef';
const CDN_BASE = 'http://localhost:4000/cdn/';
const VALID_BLURHASH = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj';

describe('@mediavault/react', () => {
  it('canonicalizes transform params alphabetically matching backend domain rules', () => {
    expect(
      canonicalizeTransformParams({
        width: 800,
        quality: 85,
        preset: 'hero',
        height: 600,
        format: 'avif',
        crop: 'attention',
      }),
    ).toBe('c-attention,f-avif,h-600,p-hero,q-85,w-800');

    expect(
      buildMediaUrl(CDN_BASE, PUBLIC_KEY, '///gallery//photo.jpg', {
        width: 'auto',
        format: 'auto',
        crop: 'fill',
      }),
    ).toBe(
      `http://localhost:4000/cdn/${PUBLIC_KEY}/tr:c-fill,f-auto,w-auto/gallery/photo.jpg`,
    );

    expect(getResponsiveWidths(800)).toEqual([360, 480, 640, 768]);
    expect(getResponsiveWidths(240)).toEqual([240]);
  });

  it('throws clear error when useMediaVault is called outside provider', () => {
    function BrokenConsumer() {
      useMediaVault();
      return null;
    }

    expect(() => render(<BrokenConsumer />)).toThrow(
      'useMediaVault must be used within a <MediaVaultProvider>',
    );
  });

  it('renders responsive MediaImage with w-auto src, clamped srcSet, and zero-CLS aspectRatio', () => {
    const { container } = render(
      <MediaVaultProvider publicKey={PUBLIC_KEY} cdnBaseUrl={CDN_BASE}>
        <MediaImage
          src="products/shoe.png"
          alt="Running shoe"
          width={900}
          height={600}
          transforms={{ crop: 'cover', quality: 80 }}
          sizes="(max-width: 768px) 100vw, 900px"
        />
      </MediaVaultProvider>,
    );

    const wrapper = container.querySelector('[data-mediavault-wrapper]') as HTMLElement;
    expect(wrapper.style.aspectRatio).toBe('900 / 600');

    const img = screen.getByRole('img', { name: 'Running shoe' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(
      `http://localhost:4000/cdn/${PUBLIC_KEY}/tr:c-cover,f-auto,q-80,w-auto/products/shoe.png`,
    );
    expect(img.getAttribute('sizes')).toBe('(max-width: 768px) 100vw, 900px');

    const srcSet = img.getAttribute('srcset') ?? '';
    expect(srcSet).toContain('w-360/products/shoe.png 360w');
    expect(srcSet).toContain('w-768/products/shoe.png 768w');
    expect(srcSet).not.toContain('w-1024');
  });

  it('supports non-responsive mode with explicit width and height in URL', () => {
    render(
      <MediaVaultProvider publicKey={PUBLIC_KEY} cdnBaseUrl={CDN_BASE}>
        <MediaImage
          src="/avatars/me.png"
          alt="Avatar"
          width={128}
          height={128}
          responsive={false}
          transforms={{ crop: 'attention', format: 'webp' }}
        />
      </MediaVaultProvider>,
    );

    const img = screen.getByRole('img', { name: 'Avatar' });
    expect(img.getAttribute('src')).toBe(
      `http://localhost:4000/cdn/${PUBLIC_KEY}/tr:c-attention,f-webp,h-128,w-128/avatars/me.png`,
    );
    expect(img.getAttribute('srcset')).toBeNull();
  });

  it('decodes BlurHash into canvas and fades placeholder out on image load', () => {
    const putImageData = vi.fn();
    const createImageData = vi.fn((w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }));

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData,
      putImageData,
    } as unknown as CanvasRenderingContext2D);

    const onLoadSpy = vi.fn();
    const { container } = render(
      <MediaVaultProvider publicKey={PUBLIC_KEY} cdnBaseUrl={CDN_BASE}>
        <MediaImage
          src="hero.jpg"
          alt="Hero banner"
          width={800}
          height={450}
          blurhash={VALID_BLURHASH}
          onLoad={onLoadSpy}
        />
      </MediaVaultProvider>,
    );

    const canvas = container.querySelector('[data-mediavault-blurhash]') as HTMLCanvasElement;
    const img = screen.getByRole('img', { name: 'Hero banner' }) as HTMLImageElement;

    expect(canvas).toBeInTheDocument();
    expect(putImageData).toHaveBeenCalledTimes(1);
    expect(canvas.style.opacity).toBe('1');
    expect(img.style.opacity).toBe('0');

    fireEvent.load(img);

    expect(onLoadSpy).toHaveBeenCalledTimes(1);
    expect(canvas.style.opacity).toBe('0');
    expect(img.style.opacity).toBe('1');
  });
});
