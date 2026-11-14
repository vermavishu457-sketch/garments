import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthHeading, AuthSwitch, DemoNotice, withNext } from '@/components/auth/AuthParts';
import { OtpForm } from '@/components/auth/OtpForm';
import { safeNextPath } from '@/lib/auth/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import type { Locale } from '@/lib/i18n/routing';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'auth' });
  return { title: t('otp.title') };
}

/** /otp — enter the 6-digit code sent by SMS (signs in, or creates the account on first use). */
export default async function OtpPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const { next: rawNext } = await searchParams;
  const next = safeNextPath(Array.isArray(rawNext) ? rawNext[0] : rawNext);
  const t = await getTranslations('auth');

  return (
    <>
      <AuthHeading title={t('otp.title')} intro={t('otp.intro')} />
      {!isSupabaseConfigured ? <DemoNotice /> : null}
      <OtpForm next={next} disabled={!isSupabaseConfigured} />
      <AuthSwitch text={t('otp.preferEmail')} href={withNext('/login', next)} label={t('otp.useEmail')} />
    </>
  );
}
