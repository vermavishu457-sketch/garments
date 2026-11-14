import type { Locale } from '@/lib/i18n/routing';
import type { Crumb } from '@/lib/seo/jsonld';

/** CONTRACT (implemented by the catalog module): visible breadcrumb trail + BreadcrumbList JSON-LD. */
export function Breadcrumbs(_props: { items: Crumb[]; locale: Locale; className?: string }) {
  return null;
}
