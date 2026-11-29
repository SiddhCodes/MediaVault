export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export type DetectedImageMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/avif'
  | 'image/gif';

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) {
    return false;
  }
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

export function detectImageMimeFromMagicBytes(header: Uint8Array): DetectedImageMime | null {
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }

  if (
    header.length >= 4 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47
  ) {
    return 'image/png';
  }

  if (header.length >= 12 && matchesAscii(header, 0, 'RIFF') && matchesAscii(header, 8, 'WEBP')) {
    return 'image/webp';
  }

  if (header.length >= 12 && matchesAscii(header, 4, 'ftyp')) {
    const scanLimit = Math.min(header.length, 64);
    for (let offset = 8; offset <= scanLimit - 4; offset += 4) {
      if (matchesAscii(header, offset, 'avif') || matchesAscii(header, offset, 'avis')) {
        return 'image/avif';
      }
    }
  }

  if (header.length >= 6 && (matchesAscii(header, 0, 'GIF87a') || matchesAscii(header, 0, 'GIF89a'))) {
    return 'image/gif';
  }

  return null;
}
