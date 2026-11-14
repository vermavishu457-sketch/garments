import { FileText, Phone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { SmartLink } from '@/components/blocks/shared/parts';
import { isSupabaseConfigured } from '@/lib/env';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { Link } from '@/lib/i18n/navigation';
import { pick, type Locale } from '@/lib/i18n/routing';
import { telLink, whatsappLink } from '@/lib/utils';

/** Sticky bottom action bar on phones: Call · WhatsApp · Get Quote (server-rendered links, no JS). */
export async function MobileActionBar({ settings }: { settings: SiteSettings }) {
  const t = await getTranslations('common');
  const { contact, brand } = settings;
  const cell =
    'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold';
  return (
    <nav
      aria-label={t('getQuote')}
      className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgb(20_22_26/0.25)] lg:hidden"
    >
      <a href={telLink(contact.phone)} className={cell}>
        <Phone className="size-5" aria-hidden="true" />
        {t('call')}
      </a>
      <a
        href={whatsappLink(contact.whatsapp, t('whatsappPrefill', { brand: brand.name }))}
        target="_blank"
        rel="noopener noreferrer"
        className={`${cell} border-x border-border text-[#0f7a41]`}
      >
        <WhatsAppIcon className="size-5" />
        WhatsApp
      </a>
      <Link href="/bulk-order#quote" className={`${cell} bg-brand text-brand-foreground`}>
        <FileText className="size-5" aria-hidden="true" />
        {t('getQuote')}
      </Link>
    </nav>
  );
}

/** Floating WhatsApp button on desktop (phones use the action bar instead). */
export async function WhatsAppFloat({ settings }: { settings: SiteSettings }) {
  const t = await getTranslations('common');
  const { contact, brand } = settings;
  if (!contact.whatsapp) return null;
  return (
    <a
      href={whatsappLink(contact.whatsapp, t('whatsappPrefill', { brand: brand.name }))}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('whatsapp')}
      className="no-print fixed bottom-6 right-6 z-40 hidden size-14 place-items-center rounded-full bg-[#128C4B] text-white shadow-lift transition-transform duration-200 ease-out-quart hover:scale-105 lg:grid"
    >
      <WhatsAppIcon className="size-7" />
    </a>
  );
}

export function AnnouncementBar({ settings, locale }: { settings: SiteSettings; locale: Locale }) {
  const { announcement } = settings;
  const text = pick(locale, announcement.text_en, announcement.text_hi);
  if (!announcement.enabled || !text) return null;
  const inner = <span className="container block py-2 text-center text-[0.8125rem] font-medium">{text}</span>;
  return (
    <div className="bg-ink text-paper">
      {announcement.href ? (
        <SmartLink href={announcement.href} className="block hover:underline">
          {inner}
        </SmartLink>
      ) : (
        inner
      )}
    </div>
  );
}

/** Honest labelling while the site still shows sample content / runs without a database. */
export async function DemoRibbon({ settings }: { settings: SiteSettings }) {
  if (!settings.isPlaceholder && isSupabaseConfigured) return null;
  const t = await getTranslations('common');
  return (
    <div className="no-print border-b border-amber-300 bg-amber-100 text-amber-950" role="note">
      <p className="container py-1.5 text-center text-[0.6875rem] leading-snug sm:text-xs">
        {settings.isPlaceholder ? t('demo.ribbon') : null} {!isSupabaseConfigured ? t('demo.mode') : null}
      </p>
    </div>
  );
}
