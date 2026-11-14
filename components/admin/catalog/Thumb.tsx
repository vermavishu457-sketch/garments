import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Small admin thumbnail. A plain <img> on purpose: admin lists show images from any
 * origin the media library allows (and brand-new uploads), where next/image's
 * remote allow-list and optimiser add nothing for a 40px preview.
 */
export function Thumb({
  src,
  alt = '',
  className,
}: {
  src: string | null | undefined;
  alt?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-foreground/[0.04] text-muted-foreground',
        className,
      )}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <ImageOff className="size-4" aria-hidden="true" />
      )}
    </span>
  );
}
