import { CircleAlert, CircleCheck, MailX } from 'lucide-react';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { notificationCopy } from '@/components/notifications/copy';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { readUnsubscribeToken } from '@/lib/notifications/links';
import { isMarketingSuppressed } from '@/lib/notifications/suppression';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: notificationCopy[locale === 'hi' ? 'hi' : 'en'].unsubscribe.title,
    robots: { index: false, follow: false },
  };
}

/** a***@example.com — enough for the owner to recognise it, useless to anyone else who sees the page. */
function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(local.length - 1, 2))}@${domain}`;
}

/** One POST button → /api/unsubscribe (works without JavaScript). */
function ActionButton({
  token,
  locale,
  action,
  variant,
  children,
}: {
  token: string;
  locale: Locale;
  action: 'unsubscribe' | 'resubscribe';
  variant: 'default' | 'outline';
  children: ReactNode;
}) {
  return (
    <form action="/api/unsubscribe" method="post">
      <input type="hidden" name="t" value={token} />
      <input type="hidden" name="l" value={locale} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="from" value="page" />
      <Button type="submit" variant={variant}>
        {children}
      </Button>
    </form>
  );
}

/**
 * /unsubscribe — e-mail preferences without logging in, reached from the footer of every mail
 * (`?t=<signed token>`) and as the confirmation after /api/unsubscribe (`?status=…`).
 * Rendered per request (it depends on the token) and never indexed.
 */
export default async function UnsubscribePage({ params, searchParams }: Props) {
  const [{ locale: rawLocale }, query] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const t = notificationCopy[locale].unsubscribe;

  const token = typeof query.t === 'string' ? query.t : null;
  const status = typeof query.status === 'string' ? query.status : null;
  let email: string | null = null;
  try {
    email = readUnsubscribeToken(token);
  } catch {
    email = null;
  }
  const masked = email ? maskEmail(email) : '';

  let icon = <MailX aria-hidden="true" />;
  let heading: string;
  let text: string;
  let action: ReactNode = null;

  if (status === 'error') {
    icon = <CircleAlert aria-hidden="true" />;
    heading = t.errorHeading;
    text = t.errorText;
  } else if (!email || !token || status === 'invalid') {
    icon = <CircleAlert aria-hidden="true" />;
    heading = t.invalidHeading;
    text = t.invalidText;
  } else if (status === 'unsubscribed') {
    icon = <CircleCheck aria-hidden="true" />;
    heading = t.doneHeading;
    text = t.doneText(masked);
    action = (
      <ActionButton token={token} locale={locale} action="resubscribe" variant="outline">
        {t.resubscribeButton}
      </ActionButton>
    );
  } else if (status === 'resubscribed') {
    icon = <CircleCheck aria-hidden="true" />;
    heading = t.resubscribedHeading;
    text = t.resubscribedText(masked);
  } else {
    // Arrived from the "E-mail preferences" footer link: show the current state and the one switch a guest has.
    const suppressed = await isMarketingSuppressed(email).catch(() => null);
    heading = t.manageHeading(masked);
    text = suppressed ? t.alreadyOff : t.subscribedText;
    action = suppressed ? (
      <ActionButton token={token} locale={locale} action="resubscribe" variant="outline">
        {t.resubscribeButton}
      </ActionButton>
    ) : (
      <ActionButton token={token} locale={locale} action="unsubscribe" variant="default">
        {t.unsubscribeButton}
      </ActionButton>
    );
  }

  return (
    <section className="container py-section-sm">
      <div className="mx-auto max-w-xl rounded-xl border border-border bg-card p-6 shadow-soft sm:p-10">
        <span className="grid size-12 place-items-center rounded-full bg-foreground/5 text-foreground [&_svg]:size-6">
          {icon}
        </span>
        <h1 className="mt-5 text-display-sm">{heading}</h1>
        <p className="mt-3 leading-relaxed text-muted-foreground" role="status">
          {text}
        </p>
        {email ? (
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t.transactionalNote}</p>
        ) : null}
        <div className="mt-7 flex flex-wrap items-center gap-3">
          {action}
          <Button asChild variant="ghost">
            <Link href="/account/notifications">{t.accountLink}</Link>
          </Button>
          <Button asChild variant="link">
            <Link href="/">{t.homeLink}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
