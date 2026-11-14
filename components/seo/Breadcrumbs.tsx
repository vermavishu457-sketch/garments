import { ChevronRight } from 'lucide-react';
import { JsonLd } from '@/components/seo/JsonLd';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { breadcrumbJsonLd, type Crumb } from '@/lib/seo/jsonld';
import { cn } from '@/lib/utils';

/**
 * Visible breadcrumb trail + BreadcrumbList JSON-LD (same items, so the markup
 * always matches what the visitor sees). The last crumb is the current page.
 * On phones the trail scrolls sideways instead of wrapping onto several lines.
 */
export function Breadcrumbs({
  items,
  locale,
  className,
}: {
  items: Crumb[];
  locale: Locale;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <nav
        aria-label={locale === 'hi' ? 'ब्रेडक्रम्ब' : 'Breadcrumb'}
        className={cn('overflow-x-auto text-[0.8125rem] text-muted-foreground', className)}
      >
        <ol className="flex items-center gap-1 whitespace-nowrap">
          {items.map((item, i) => {
            const last = i === items.length - 1;
            return (
              <li key={item.path} className="flex items-center gap-1">
                {i > 0 ? <ChevronRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" /> : null}
                {last ? (
                  <span aria-current="page" className="font-medium text-foreground">
                    {item.name}
                  </span>
                ) : (
                  <Link
                    href={item.path}
                    className="inline-flex min-h-8 items-center underline decoration-transparent underline-offset-4 transition-colors hover:text-foreground hover:decoration-brand"
                  >
                    {item.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(items, locale)} />
    </>
  );
}
