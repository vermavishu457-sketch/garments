import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthHeading, DemoNotice } from '@/components/auth/AuthParts';
import { ResetPasswordForm } from '@/components/auth/PasswordForms';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { getSessionUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';

type Props = { params: Promise<{ locale: string }> };

// Depends on the session cookie created by the recovery link.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'auth' });
  return { title: t('reset.title') };
}

/**
 * /reset-password — reached from the recovery e-mail via /auth/callback or /auth/confirm,
 * which sign the visitor in. Without that session the link was old or already used.
 */
export default async function ResetPasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations('auth');
  const user = await getSessionUser();

  return (
    <>
      <AuthHeading title={t('reset.title')} intro={user ? t('reset.intro') : undefined} />
      {!isSupabaseConfigured ? (
        <DemoNotice />
      ) : user ? (
        <ResetPasswordForm />
      ) : (
        <>
          <Alert tone="warning" role="alert" title={t('reset.expiredTitle')}>
            {t('reset.expiredText')}
          </Alert>
          <Button asChild variant="brand" size="lg" className="mt-6 w-full">
            <Link href="/forgot-password">{t('reset.requestNew')}</Link>
          </Button>
        </>
      )}
    </>
  );
}
