import { Mail, MapPin, Phone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { CookieSettingsButton } from '@/components/analytics/CookieSettingsButton';
import {
  FacebookIcon,
  InstagramIcon,
  LinkedinIcon,
  WhatsAppIcon,
  YoutubeIcon,
} from '@/components/blocks/shared/icons';
import { SmartLink } from '@/components/blocks/shared/parts';
import { getCategories } from '@/lib/data/catalog';
import { getNavigation } from '@/lib/data/content';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { Link } from '@/lib/i18n/navigation';
import { pick, type Locale } from '@/lib/i18n/routing';
import { telLink, whatsappLink } from '@/lib/utils';
import { LanguageSwitcher } from './LanguageSwitcher';
import { defaultFooterNav } from './nav-defaults';

/** Footer with consistent NAP (name, address, phone), GSTIN, hours and every key link. */
export async function Footer({ locale, settings }: { locale: Locale; settings: SiteSettings }) {
  const [t, tc, th, categories, customFooter, customLegal] = await Promise.all([
    getTranslations('nav'),
    getTranslations('common'),
    getTranslations('howto'),
    getCategories(locale),
    getNavigation('footer', locale),
    getNavigation('legal', locale),
  ]);
  const { brand, contact, legal, social } = settings;
  const defaults = defaultFooterNav(t);
  const columns = customFooter
    ? customFooter.map((group) => ({ title: group.label, items: group.children }))
    : [
        { title: tc('footer.company'), items: defaults.company },
        { title: tc('footer.buyers'), items: defaults.buyers },
      ];
  const legalLinks = customLegal ?? defaults.legal;
  const address = [
    contact.address_line1,
    contact.address_line2,
    contact.city,
    [contact.state, contact.pincode].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ');
  const socials = [
    { href: social.instagram, label: 'Instagram', Icon: InstagramIcon },
    { href: social.facebook, label: 'Facebook', Icon: FacebookIcon },
    { href: social.linkedin, label: 'LinkedIn', Icon: LinkedinIcon },
    { href: social.youtube, label: 'YouTube', Icon: YoutubeIcon },
  ].filter((s): s is typeof s & { href: string } => Boolean(s.href));
  const linkClass = 'inline-block py-1.5 text-[0.9375rem] text-paper/70 transition-colors hover:text-paper';
  const heading = 'mb-4 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-paper/50';

  return (
    <footer className="section-ink pb-24 pt-16 lg:pb-10 lg:pt-24">
      <div className="container">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2.7fr] lg:gap-20">
          <div>
            <p className="font-display text-4xl font-medium leading-none tracking-tight lg:text-5xl">
              {brand.name}
            </p>
            <p className="mt-5 max-w-sm leading-relaxed text-paper/70">
              {pick(locale, brand.description_en, brand.description_hi)}
            </p>
            {socials.length > 0 ? (
              <ul className="mt-6 flex gap-2">
                {socials.map(({ href, label, Icon }) => (
                  <li key={label}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer me"
                      aria-label={label}
                      className="grid size-10 place-items-center rounded-full border border-paper/20 text-paper/80 transition-colors hover:border-paper hover:text-paper"
                    >
                      <Icon className="size-4" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-4">
            <nav aria-label={tc('footer.manufacture')}>
              <h2 className={heading}>{tc('footer.manufacture')}</h2>
              <ul>
                {categories.map((category) => (
                  <li key={category.id}>
                    <Link href={`/products/${category.slug}`} className={linkClass}>
                      {category.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            {columns.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <h2 className={heading}>{column.title}</h2>
                <ul>
                  {column.items.map((item) => (
                    <li key={item.id}>
                      <SmartLink href={item.href} className={linkClass}>
                        {item.label}
                      </SmartLink>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
            <div className="col-span-2 md:col-span-1">
              <h2 className={heading}>{tc('footer.contact')}</h2>
              <address className="space-y-3 text-[0.9375rem] not-italic text-paper/70">
                <p className="flex gap-2.5">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>
                    <span className="block font-medium text-paper">{brand.legal_name}</span>
                    {address}
                  </span>
                </p>
                <p>
                  <a href={telLink(contact.phone)} className="flex items-center gap-2.5 hover:text-paper">
                    <Phone className="size-4 shrink-0 text-brand" aria-hidden="true" />
                    {contact.phone}
                  </a>
                </p>
                <p>
                  <a
                    href={whatsappLink(contact.whatsapp, tc('whatsappPrefill', { brand: brand.name }))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 hover:text-paper"
                  >
                    <WhatsAppIcon className="size-4 shrink-0 text-brand" />
                    {contact.whatsapp}
                  </a>
                </p>
                <p>
                  <a
                    href={`mailto:${contact.email}`}
                    className="flex items-center gap-2.5 break-all hover:text-paper"
                  >
                    <Mail className="size-4 shrink-0 text-brand" aria-hidden="true" />
                    {contact.email}
                  </a>
                </p>
                <p className="text-sm">
                  <span className="text-paper/50">{tc('footer.hours')}: </span>
                  {pick(locale, contact.hours_en, contact.hours_hi)}
                </p>
                {legal.gstin ? (
                  <p className="text-sm">
                    <span className="text-paper/50">{tc('footer.gstin')}: </span>
                    <span className="font-mono">{legal.gstin}</span>
                  </p>
                ) : null}
              </address>
            </div>
          </div>
        </div>

        <div className="stitch mt-14 text-paper" aria-hidden="true" />
        <div className="mt-6 flex flex-col gap-4 text-sm text-paper/60 md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {brand.legal_name}. {tc('footer.rights')} · {tc('footer.madeIn')}
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {legalLinks.map((item) => (
              <SmartLink key={item.id} href={item.href} className="hover:text-paper">
                {item.label}
              </SmartLink>
            ))}
            <CookieSettingsButton label={th('consent.settings')} className="hover:text-paper" />
            <LanguageSwitcher tone="dark" />
          </div>
        </div>
      </div>
    </footer>
  );
}
