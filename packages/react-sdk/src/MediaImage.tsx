import { decode as decodeBlurhash } from 'blurhash';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ImgHTMLAttributes,
  type SyntheticEvent,
} from 'react';
import { useMediaVault } from './context.js';
import {
  buildMediaSrcSet,
  buildMediaUrl,
  type MediaTransformOptions,
} from './url.js';

export type MediaImageTransforms = Omit<MediaTransformOptions, 'width' | 'height'>;

export interface MediaImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'width' | 'height'> {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  blurhash?: string;
  transforms?: MediaImageTransforms;
  responsive?: boolean;
  sizes?: string;
  className?: string;
}

const BLURHASH_SIZE = 32;

export function MediaImage({
  src,
  alt,
  width,
  height,
  blurhash,
  transforms,
  responsive = true,
  sizes = '100vw',
  className,
  style,
  onLoad,
  loading = 'lazy',
  decoding = 'async',
  ...imgProps
}: MediaImageProps) {
  const { publicKey, cdnBaseUrl } = useMediaVault();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
  }, [src, blurhash]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!blurhash || !canvas) {
      return;
    }

    try {
      const pixels = decodeBlurhash(blurhash, BLURHASH_SIZE, BLURHASH_SIZE);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return;
      }
      const imageData = ctx.createImageData(BLURHASH_SIZE, BLURHASH_SIZE);
      imageData.data.set(pixels);
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Ignore malformed blurhash strings safely
    }
  }, [blurhash]);

  const resolvedFormat = transforms?.format ?? 'auto';

  const resolvedSrc = useMemo(() => {
    if (responsive) {
      return buildMediaUrl(cdnBaseUrl, publicKey, src, {
        ...transforms,
        format: resolvedFormat,
        width: 'auto',
      });
    }
    return buildMediaUrl(cdnBaseUrl, publicKey, src, {
      ...transforms,
      format: resolvedFormat,
      width,
      height,
    });
  }, [cdnBaseUrl, publicKey, src, transforms, resolvedFormat, responsive, width, height]);

  const resolvedSrcSet = useMemo(() => {
    if (!responsive) {
      return undefined;
    }
    return buildMediaSrcSet(cdnBaseUrl, publicKey, src, width, {
      ...transforms,
      format: resolvedFormat,
    });
  }, [responsive, cdnBaseUrl, publicKey, src, width, transforms, resolvedFormat]);

  const aspectRatio =
    width !== undefined && height !== undefined && width > 0 && height > 0
      ? `${width} / ${height}`
      : undefined;

  const containerStyle: CSSProperties = {
    position: 'relative',
    overflow: 'hidden',
    ...(aspectRatio ? { aspectRatio } : {}),
    ...style,
  };

  const canvasStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    pointerEvents: 'none',
    opacity: loaded ? 0 : 1,
    transition: 'opacity 250ms ease',
  };

  const imageStyle: CSSProperties = {
    display: 'block',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    opacity: blurhash && !loaded ? 0 : 1,
    transition: blurhash ? 'opacity 250ms ease' : undefined,
  };

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    setLoaded(true);
    onLoad?.(event);
  };

  return (
    <div className={className} style={containerStyle} data-mediavault-wrapper="">
      {blurhash ? (
        <canvas
          ref={canvasRef}
          width={BLURHASH_SIZE}
          height={BLURHASH_SIZE}
          aria-hidden="true"
          data-mediavault-blurhash=""
          style={canvasStyle}
        />
      ) : null}
      <img
        {...imgProps}
        src={resolvedSrc}
        srcSet={resolvedSrcSet}
        sizes={responsive ? sizes : undefined}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
        onLoad={handleLoad}
        style={imageStyle}
      />
    </div>
  );
}
