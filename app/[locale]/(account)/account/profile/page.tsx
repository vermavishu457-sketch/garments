import { LogOut } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ChangePasswordForm, ProfileForm } from '@/components/account/ProfileForms';
import { AccountPageHeader, Section } from '@/components/account/ui';
import { Button } from '@/components/ui/button';
import { getLoginMethods } from '@/lib/account/data';
import { normalizeIndianMobile } from '@/lib/auth/schemas';
import { requireUser } from '@/lib/auth/session';
import type { Locale } from '@/lib/i18n/routing';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('profile.title') };
}

/** /account/profile — personal details, language (en / hi), WhatsApp + marketing consent, password, sign out. */
export default async function ProfilePage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t, login] = await Promise.all([requireUser(), getTranslations('account'), getLoginMethods()]);
  const { profile } = user;

  const signInWith = [
    user.email ? { label: t('profile.login.email'), value: user.email } : null,
    user.phone ? { label: t('profile.login.phone'), value: `+${user.phone.replace(/^\+/, '')}` } : null,
    login.providers.includes('google')
      ? { label: t('profile.login.google'), value: t('profile.login.linked') }
      : null,
  ].filter((row): row is { label: string; value: string } => row !== null);

  return (
    <>
      <AccountPageHeader title={t('profile.title')} description={t('profile.intro')} />
      <div className="space-y-6">
        <Section title={t('profile.detailsTitle')}>
          <ProfileForm
            profile={{
              full_name: profile.full_name,
              // Auth stores '9198…'; the form works with the 10-digit number
              phone: normalizeIndianMobile(profile.phone) ?? profile.phone,
              preferred_language: profile.preferred_language,
              whatsapp_opt_in: profile.whatsapp_opt_in,
              marketing_opt_in: profile.marketing_opt_in,
            }}
          />
        </Section>

        <Section title={t('profile.login.title')} description={t('profile.login.text')}>
          <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            {signInWith.map((row) => (
              <div key={row.label}>
                <dt className="text-xs text-muted-foreground">{row.label}</dt>
                <dd className="font-medium [overflow-wrap:anywhere]">{row.value}</dd>
              </div>
            ))}
          </dl>
        </Section>

        {/* a password only makes sense with an e-mail address to sign in with */}
        {user.email ? (
          <Section
            title={login.hasPassword ? t('profile.password.title') : t('profile.password.setTitle')}
            description={login.hasPassword ? undefined : t('profile.password.setText')}
          >
            <ChangePasswordForm hasPassword={login.hasPassword} />
          </Section>
        ) : null}

        <Section title={t('profile.signOutTitle')} description={t('profile.signOutText')}>
          <form action="/auth/signout" method="post">
            <input type="hidden" name="locale" value={locale} />
            <Button type="submit" variant="outline">
              <LogOut aria-hidden="true" />
              {t('nav.signOut')}
            </Button>
          </form>
        </Section>
      </div>
    </>
  );
}
