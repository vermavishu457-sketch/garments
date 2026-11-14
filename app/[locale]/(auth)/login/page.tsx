import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthHeading, AuthSwitch, DemoNotice, withNext } from '@/components/auth/AuthParts';
import { LoginForm } from '@/components/auth/LoginForm';
import { Alert } from '@/components/ui/misc';
import { safeNextPath } from '@/lib/auth/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import type { Locale } from '@/lib/i18n/routing';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const LINK_ERRORS = ['link', 'oauth', 'demo'] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'auth' });
  return { title: t('login.title') };
}

/** /login — e-mail + password, phone OTP, Google. `?next=` is honoured only for same-site paths. */
export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const query = await searchParams;
  const next = safeNextPath(first(query.next));
  const error = LINK_ERRORS.find((code) => code === first(query.error));
  const t = await getTranslations('auth');

  return (
    <>
      <AuthHeading title={t('login.title')} intro={t('login.intro')} />
      {!isSupabaseConfigured ? <DemoNotice /> : null}
      {error && (error !== 'demo' || isSupabaseConfigured) ? (
        <Alert tone="danger" role="alert" className="mb-6">
          {t(`login.error.${error}`)}
        </Alert>
      ) : null}
      <LoginForm
        next={next}
        disabled={!isSupabaseConfigured}
        defaultTab={first(query.tab) === 'phone' ? 'phone' : 'email'}
      />
      <AuthSwitch
        text={t('login.noAccount')}
        href={withNext('/signup', next)}
        label={t('login.createAccount')}
      />
    </>
  );
}
