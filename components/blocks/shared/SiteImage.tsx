import Image from 'next/image';
import { blurhashToDataURL } from '@/lib/images/blurhash';
import { cn } from '@/lib/utils';

export type SiteImageValue = {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
  blurhash?: string | null;
  focalX?: number;
  focalY?: number;
};

/**
 * next/image wrapper used by every block.
 *  · always `fill` inside a parent with an aspect-ratio → zero layout shift
 *  · AVIF/WebP + responsive `sizes`, lazy below the fold, blur placeholder from blurhash
 *  · `priority` for the LCP image (first block) → preload + fetchpriority=high
 *  · SVG placeholders are served as-is (they are tiny vectors)
 *  · empty url → neutral textured box (never a broken image)
 */
export function SiteImage({
  image,
  sizes,
  priority = false,
  className,
  quality = 75,
}: {
  image: SiteImageValue | null | undefined;
  sizes: string;
  priority?: boolean;
  className?: string;
  quality?: 60 | 75 | 85;
}) {
  if (!image?.url) {
    return (
      <div aria-hidden="true" className={cn('texture-twill absolute inset-0 bg-paper-300', className)} />
    );
  }
  const isSvg = image.url.endsWith('.svg');
  const blur = isSvg ? undefined : blurhashToDataURL(image.blurhash);
  const objectPosition =
    image.focalX !== undefined && image.focalY !== undefined
      ? `${Math.round(image.focalX * 100)}% ${Math.round(image.focalY * 100)}%`
      : undefined;
  return (
    <Image
      src={image.url}
      alt={image.alt ?? ''}
      fill
      sizes={sizes}
      priority={priority}
      fetchPriority={priority ? 'high' : undefined}
      quality={quality}
      unoptimized={isSvg}
      placeholder={blur ? 'blur' : 'empty'}
      blurDataURL={blur}
      className={cn('object-cover', className)}
      style={objectPosition ? { objectPosition } : undefined}
    />
  );
}
