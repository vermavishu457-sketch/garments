import Image from 'next/image';
import type { BrandSettings } from '@/lib/data/settings-schema';
import { Link } from '@/lib/i18n/navigation';
import { cn } from '@/lib/utils';

/** Wordmark (or the uploaded logo) linking home. */
export function Logo({
  brand,
  className,
  tagline,
}: {
  brand: BrandSettings;
  className?: string;
  tagline?: string;
}) {
  return (
    <Link
      href="/"
      className={cn('group inline-flex items-center gap-2.5', className)}
      aria-label={`${brand.name} – home`}
    >
      {brand.logo_url ? (
        <Image
          src={brand.logo_url}
          alt={brand.name}
          width={160}
          height={40}
          className="h-9 w-auto"
          unoptimized={brand.logo_url.endsWith('.svg')}
        />
      ) : (
        <>
          <span
            className="grid size-9 shrink-0 place-items-center rounded-md bg-brand font-display text-lg font-semibold leading-none text-brand-foreground"
            aria-hidden="true"
          >
            {brand.name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="flex flex-col leading-none">
            <span className="font-display text-xl font-medium tracking-tight">{brand.name}</span>
            {tagline ? (
              <span className="mt-1 hidden text-[0.625rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground sm:block">
                {tagline}
              </span>
            ) : null}
          </span>
        </>
      )}
    </Link>
  );
}
