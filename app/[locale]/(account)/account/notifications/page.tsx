import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { AccountPageHeader, Section } from '@/components/account/ui';
import { notificationCopy } from '@/components/notifications/copy';
import { PreferencesForm } from '@/components/notifications/PreferencesForm';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { getMyNotifications } from '@/lib/notifications/actions';
import { parsePrefs, toWhatsAppNumber } from '@/lib/notifications/routing';
import { formatDate } from '@/lib/utils';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: notificationCopy[locale === 'hi' ? 'hi' : 'en'].prefs.title };
}

/**
 * /account/notifications — how the customer wants to be contacted.
 * Transactional e-mail is always on (explained, not switchable); WhatsApp and marketing e-mail are
 * explicit opt-ins; in-app notifications can be switched off. Saved through the user's own session
 * (RLS) by `saveNotificationPreferences`. Below: the latest in-app notifications as a plain list.
 */
export default async function NotificationPreferencesPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const user = await requireUser(localePath(locale, '/account/notifications'));
  const { profile } = user;
  const t = notificationCopy[locale].prefs;
  const feed = await getMyNotifications();

  const whatsappNumber = toWhatsAppNumber(profile.phone ?? user.phone);
  const phone = whatsappNumber ? `+91 ${whatsappNumber.slice(2, 7)} ${whatsappNumber.slice(7)}` : null;

  return (
    <>
      <AccountPageHeader title={t.title} description={t.intro} />
      <div className="space-y-6">
        <Section title={t.channels}>
          <PreferencesForm
            locale={locale}
            email={profile.email ?? user.email}
            phone={phone}
            initial={{
              whatsapp: profile.whatsapp_opt_in,
              marketing: profile.marketing_opt_in,
              inApp: parsePrefs(profile.notification_prefs).in_app,
            }}
          />
        </Section>

        <Section title={t.recent}>
          {feed.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.recentEmpty}</p>
          ) : (
            <ul className="divide-y divide-border">
              {feed.items.map((item) => {
                const body = (
                  <>
                    <span className="block text-sm font-medium">{item.title}</span>
                    {item.body ? (
                      <span className="mt-0.5 block text-sm text-muted-foreground">{item.body}</span>
                    ) : null}
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatDate(item.created_at, locale, 'datetime')}
                    </span>
                  </>
                );
                return (
                  <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                    {item.href && item.href.startsWith('/') && !item.href.startsWith('//') ? (
                      <Link href={item.href} className="block rounded-md hover:text-brand-strong">
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
