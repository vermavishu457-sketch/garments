import {
  ArrowLeft,
  Bell,
  Building2,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  Receipt,
  Shirt,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AccountNav, type AccountNavItem } from '@/components/account/AccountNav';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { CustomerNotificationBell } from '@/components/notifications/CustomerNotificationBell';
import { Badge } from '@/components/ui/badge';
import { isStaffRole } from '@/lib/auth/permissions';
import { isApprovedB2B, requireUser } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { pickMessages } from '@/lib/i18n/messages';
import { Link } from '@/lib/i18n/navigation';
import { localePath, type Locale } from '@/lib/i18n/routing';

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Everything under /account is rendered per request for the signed-in customer.
export const dynamic = 'force-dynamic';

/**
 * Customer account shell. `requireUser()` verifies the session with Supabase Auth on
 * the server (proxy.ts is only the first gate) and redirects guests to /login.
 * Desktop: side navigation. Phones: a horizontally scrolling rail under the header.
 */
export default async function AccountLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const user = await requireUser(localePath(locale, '/account'));
  const [settings, t, messages] = await Promise.all([
    getSiteSettings(),
    getTranslations('account'),
    getMessages(),
  ]);

  const items: AccountNavItem[] = [
    { href: '/account', label: t('nav.overview'), icon: <LayoutDashboard aria-hidden="true" /> },
    { href: '/account/orders', label: t('nav.orders'), icon: <Package aria-hidden="true" /> },
    { href: '/account/quotes', label: t('nav.quotes'), icon: <FileText aria-hidden="true" /> },
    { href: '/account/samples', label: t('nav.samples'), icon: <Shirt aria-hidden="true" /> },
    { href: '/account/invoices', label: t('nav.invoices'), icon: <Receipt aria-hidden="true" /> },
    { href: '/account/addresses', label: t('nav.addresses'), icon: <MapPin aria-hidden="true" /> },
    { href: '/account/business', label: t('nav.business'), icon: <Building2 aria-hidden="true" /> },
    { href: '/account/notifications', label: t('nav.notifications'), icon: <Bell aria-hidden="true" /> },
    { href: '/account/profile', label: t('nav.profile'), icon: <User aria-hidden="true" /> },
  ];
  const displayName =
    user.profile.full_name || user.email || (user.phone ? `+${user.phone}` : t('nav.customer'));

  return (
    // account + b2b are included so client components of the quotes / samples pages work too
    <NextIntlClientProvider
      locale={locale}
      messages={pickMessages(messages, ['common', 'forms', 'cart', 'account', 'b2b'])}
    >
      <a href="#main" className="skip-link">
        {t('nav.skip')}
      </a>
      <div className="min-h-dvh">
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
          <div className="container flex h-16 items-center justify-between gap-3">
            <Logo brand={settings.brand} />
            <div className="flex items-center gap-1 sm:gap-2">
              <LanguageSwitcher className="mr-1" />
              <CustomerNotificationBell userId={user.id} locale={locale} />
              <form action="/auth/signout" method="post">
                <input type="hidden" name="locale" value={locale} />
                <button
                  type="submit"
                  className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
                  aria-label={t('nav.signOut')}
                  title={t('nav.signOut')}
                >
                  <LogOut className="size-5" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>
        </header>
        {/* phones: scrolls away with the page so the sticky bar stays one row tall */}
        <AccountNav
          items={items}
          label={t('nav.label')}
          orientation="horizontal"
          className="border-b border-border lg:hidden"
        />

        <div className="container grid gap-8 py-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12 lg:py-12">
          <aside className="hidden lg:block">
            <div className="sticky top-24">
              <div className="mb-5 border-b border-border pb-5">
                <p className="truncate font-semibold" title={displayName}>
                  {displayName}
                </p>
                {user.profile.full_name && user.email ? (
                  <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                ) : null}
                {isApprovedB2B(user) ? (
                  <Badge variant="soft" className="mt-2">
                    {t('nav.businessBadge')}
                  </Badge>
                ) : null}
              </div>
              <AccountNav items={items} label={t('nav.label')} orientation="vertical" />
              <div className="mt-5 space-y-0.5 border-t border-border pt-5 text-sm">
                {isStaffRole(user.profile.role) ? (
                  // admin is English-only → plain link, no locale prefix
                  <NextLink
                    href="/admin"
                    className="flex min-h-11 items-center gap-2.5 rounded-md px-3 font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    {t('nav.admin')}
                  </NextLink>
                ) : null}
                <Link
                  href="/"
                  className="flex min-h-11 items-center gap-2.5 rounded-md px-3 font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  {t('nav.backToSite')}
                </Link>
              </div>
            </div>
          </aside>

          <main id="main" tabIndex={-1} className="min-w-0 outline-none">
            {children}
          </main>
        </div>
      </div>
    </NextIntlClientProvider>
  );
}
