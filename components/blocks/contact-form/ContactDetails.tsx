import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { pick, type Locale } from '@/lib/i18n/routing';
import { cn, telLink, whatsappLink } from '@/lib/utils';
import { WhatsAppIcon } from '../shared/icons';

/** One-line postal address from Site settings. */
export function fullAddress(contact: SiteSettings['contact']): string {
  return [
    contact.address_line1,
    contact.address_line2,
    contact.city,
    [contact.state, contact.pincode].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ');
}

/** "Open in Google Maps" search link built from the address (works without an embed URL). */
export function mapsSearchUrl(settings: SiteSettings): string {
  const { contact, brand } = settings;
  const query =
    contact.latitude !== null && contact.longitude !== null
      ? `${contact.latitude},${contact.longitude}`
      : `${brand.name}, ${fullAddress(contact)}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 border-b border-border py-5 first:pt-0 last:border-b-0 last:pb-0">
      <span className="grid size-11 shrink-0 place-items-center rounded-full border border-border text-brand-strong [&_svg]:size-5 [.section-ink_&]:text-brand">
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className="mt-1 break-words text-base leading-relaxed">{children}</dd>
      </div>
    </div>
  );
}

const linkClass =
  'inline-flex min-h-11 items-center font-medium underline decoration-foreground/30 underline-offset-[6px] transition-colors hover:decoration-brand lg:min-h-0';

/**
 * Phone, WhatsApp, e-mail, address and hours from Site settings — shown beside the
 * enquiry form and in the map block. Plain server-rendered links (tel:, wa.me, mailto:).
 */
export async function ContactDetails({
  settings,
  locale,
  showDirections = true,
  className,
}: {
  settings: SiteSettings;
  locale: Locale;
  showDirections?: boolean;
  className?: string;
}) {
  const [t, tc] = await Promise.all([getTranslations('forms.contact'), getTranslations('common')]);
  const { contact, brand } = settings;
  const address = fullAddress(contact);
  const hours = pick(locale, contact.hours_en, contact.hours_hi);
  return (
    <dl className={cn('text-foreground', className)}>
      {contact.phone ? (
        <Row icon={<Phone aria-hidden="true" strokeWidth={1.5} />} label={t('phone')}>
          <a href={telLink(contact.phone)} className={linkClass}>
            {contact.phone}
          </a>
        </Row>
      ) : null}
      {contact.whatsapp ? (
        <Row icon={<WhatsAppIcon />} label={t('whatsapp')}>
          <a
            href={whatsappLink(contact.whatsapp, tc('whatsappPrefill', { brand: brand.name }))}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {contact.whatsapp}
          </a>
        </Row>
      ) : null}
      {contact.email ? (
        <Row icon={<Mail aria-hidden="true" strokeWidth={1.5} />} label={t('email')}>
          <a href={`mailto:${contact.email}`} className={linkClass}>
            {contact.email}
          </a>
        </Row>
      ) : null}
      {address ? (
        <Row icon={<MapPin aria-hidden="true" strokeWidth={1.5} />} label={t('address')}>
          <address className="not-italic">
            {brand.legal_name || brand.name}
            <br />
            {address}
          </address>
          {/* A maps link for a placeholder address would send buyers nowhere. */}
          {showDirections && !settings.isPlaceholder ? (
            <a
              href={mapsSearchUrl(settings)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(linkClass, 'mt-1 text-sm')}
            >
              {t('directions')}
            </a>
          ) : null}
        </Row>
      ) : null}
      {hours ? (
        <Row icon={<Clock aria-hidden="true" strokeWidth={1.5} />} label={t('hours')}>
          {hours}
        </Row>
      ) : null}
    </dl>
  );
}
