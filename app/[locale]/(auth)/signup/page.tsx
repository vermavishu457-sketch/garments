import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthHeading, AuthSwitch, DemoNotice, withNext } from '@/components/auth/AuthParts';
import { SignupForm } from '@/components/auth/SignupForm';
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
  return { title: t('signup.title') };
}

/** /signup — name, e-mail, password, optional phone. Business buyers register afterwards at /account/business. */
export default async function SignupPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const { next: rawNext } = await searchParams;
  const next = safeNextPath(Array.isArray(rawNext) ? rawNext[0] : rawNext);
  const t = await getTranslations('auth');

  return (
    <>
      <AuthHeading title={t('signup.title')} intro={t('signup.intro')} />
      {!isSupabaseConfigured ? <DemoNotice /> : null}
      <SignupForm next={next} disabled={!isSupabaseConfigured} />
      <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
        {t('signup.businessNote')}
      </p>
      <AuthSwitch text={t('signup.haveAccount')} href={withNext('/login', next)} label={t('signup.signIn')} />
    </>
  );
}
