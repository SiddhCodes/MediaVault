import { describe, expect, it } from 'vitest';
import { detectImageMimeFromMagicBytes } from '../../src/domain/magicBytes.js';

describe('domain/magicBytes', () => {
  it('detects valid JPEG, PNG, WebP, AVIF, and GIF binary signatures', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
    ]);
    const avif = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x1c]),
      Buffer.from('ftypavif'),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
    ]);
    const avifSequence = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x1c]),
      Buffer.from('ftypavis'),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
    ]);
    const gif87 = Buffer.from('GIF87a\x01\x00\x01\x00');
    const gif89 = Buffer.from('GIF89a\x01\x00\x01\x00');

    expect(detectImageMimeFromMagicBytes(jpeg)).toBe('image/jpeg');
    expect(detectImageMimeFromMagicBytes(png)).toBe('image/png');
    expect(detectImageMimeFromMagicBytes(webp)).toBe('image/webp');
    expect(detectImageMimeFromMagicBytes(avif)).toBe('image/avif');
    expect(detectImageMimeFromMagicBytes(avifSequence)).toBe('image/avif');
    expect(detectImageMimeFromMagicBytes(gif87)).toBe('image/gif');
    expect(detectImageMimeFromMagicBytes(gif89)).toBe('image/gif');
  });

  it('returns null for executables, HTML/SVG text, empty, or truncated bytes', () => {
    expect(detectImageMimeFromMagicBytes(Buffer.from('MZ\x90\x00\x03\x00'))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.alloc(0))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Uint8Array.from([0xff, 0xd8]))).toBeNull();
  });
});
