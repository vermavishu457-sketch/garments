import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/misc';
import { Link } from '@/lib/i18n/navigation';

/** Page heading used by every auth screen (one <h1> per page). */
export function AuthHeading({ title, intro }: { title: string; intro?: ReactNode }) {
  return (
    <div className="mb-7">
      <h1 className="text-display-sm">{title}</h1>
      {intro ? <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{intro}</p> : null}
    </div>
  );
}

/** Demo mode (no Supabase env): the page still renders, forms are disabled, and we say why. */
export async function DemoNotice() {
  const t = await getTranslations('auth');
  return (
    <Alert tone="warning" title={t('demo.title')} role="status" className="mb-6">
      {t('demo.text')}
    </Alert>
  );
}

/** "New here? Create an account" style footer line. */
export function AuthSwitch({ text, href, label }: { text: string; href: string; label: string }) {
  return (
    <p className="mt-8 text-center text-sm text-muted-foreground">
      {text}{' '}
      <Link
        href={href}
        className="inline-flex min-h-11 items-center font-semibold text-brand-strong underline-offset-4 hover:underline"
      >
        {label}
      </Link>
    </p>
  );
}

/** Keeps `?next=` when moving between login / signup. */
export function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}
