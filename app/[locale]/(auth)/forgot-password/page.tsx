import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthHeading, AuthSwitch, DemoNotice } from '@/components/auth/AuthParts';
import { ForgotPasswordForm } from '@/components/auth/PasswordForms';
import { isSupabaseConfigured } from '@/lib/env';
import type { Locale } from '@/lib/i18n/routing';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'auth' });
  return { title: t('forgot.title') };
}

/** /forgot-password — e-mails a reset link (never says whether the address is registered). */
export default async function ForgotPasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations('auth');

  return (
    <>
      <AuthHeading title={t('forgot.title')} intro={t('forgot.intro')} />
      {!isSupabaseConfigured ? <DemoNotice /> : null}
      <ForgotPasswordForm disabled={!isSupabaseConfigured} />
      <AuthSwitch text={t('forgot.remembered')} href="/login" label={t('signup.signIn')} />
    </>
  );
}
