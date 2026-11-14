import { ArrowUpRight, ChevronDown, Phone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { SmartLink } from '@/components/blocks/shared/parts';
import { Button } from '@/components/ui/button';
import { getCategories } from '@/lib/data/catalog';
import { getNavigation } from '@/lib/data/content';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { telLink, whatsappLink } from '@/lib/utils';
import { HeaderActions } from './HeaderActions';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { MobileMenu } from './MobileMenu';
import { defaultHeaderNav } from './nav-defaults';

/**
 * Site header — a Server Component. Desktop: mega menu driven purely by CSS
 * (:hover / :focus-within), so it costs no JavaScript and every link is in the
 * HTML for crawlers. Mobile: a simple drawer (small client island).
 */
export async function Header({ locale, settings }: { locale: Locale; settings: SiteSettings }) {
  const [t, tc, categories, customNav, customMobile] = await Promise.all([
    getTranslations('nav'),
    getTranslations('common'),
    getCategories(locale),
    getNavigation('header', locale),
    getNavigation('mobile', locale),
  ]);
  const nav = customNav ?? defaultHeaderNav(t);
  // The drawer uses its own menu when the admin has customised one, else the header menu.
  const mobileNav = customMobile ?? nav;
  const { brand, contact } = settings;

  const megaPanel =
    'invisible absolute inset-x-0 top-full z-40 translate-y-1 border-b border-border bg-card opacity-0 shadow-lift transition-[opacity,transform,visibility] duration-200 ease-out-quart group-hover/item:visible group-hover/item:translate-y-0 group-hover/item:opacity-100 group-focus-within/item:visible group-focus-within/item:translate-y-0 group-focus-within/item:opacity-100';
  const navLink =
    'inline-flex h-header items-center gap-1 px-3 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground';

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
      <div className="container relative flex h-header items-center justify-between gap-4">
        <div className="flex items-center gap-1">
          <MobileMenu label={tc('menu')} title={brand.name} closeLabel={tc('close')}>
            <nav aria-label={tc('menu')} className="px-2 py-3">
              <ul>
                {mobileNav.map((item) => (
                  <li key={item.id} className="border-b border-border/60 last:border-0">
                    <SmartLink
                      href={item.href}
                      className="flex min-h-12 items-center justify-between px-3 text-base font-semibold"
                    >
                      {item.label}
                    </SmartLink>
                    {item.href === '/products' ? (
                      <ul className="grid grid-cols-2 gap-x-2 px-3 pb-3">
                        {categories.map((category) => (
                          <li key={category.id}>
                            <Link
                              href={`/products/${category.slug}`}
                              className="flex min-h-10 items-center text-sm text-muted-foreground"
                            >
                              {category.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.children.length > 0 ? (
                      <ul className="px-3 pb-3">
                        {item.children.map((child) => (
                          <li key={child.id}>
                            <SmartLink
                              href={child.href}
                              className="flex min-h-10 items-center text-sm text-muted-foreground"
                            >
                              {child.label}
                            </SmartLink>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
              <div className="mt-4 grid gap-2 px-3 pb-6">
                <Button asChild variant="brand">
                  <Link href="/bulk-order#quote">{tc('getBulkQuote')}</Link>
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild variant="outline">
                    <a href={telLink(contact.phone)}>
                      <Phone aria-hidden="true" />
                      {tc('call')}
                    </a>
                  </Button>
                  <Button asChild variant="whatsapp">
                    <a
                      href={whatsappLink(contact.whatsapp, tc('whatsappPrefill', { brand: brand.name }))}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <WhatsAppIcon className="size-4" />
                      WhatsApp
                    </a>
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-sm">
                  <Link href="/account" className="font-medium">
                    {tc('account')}
                  </Link>
                  <Link href="/track" className="font-medium">
                    {t('track')}
                  </Link>
                  <LanguageSwitcher />
                </div>
              </div>
            </nav>
          </MobileMenu>
          <Logo brand={brand} tagline={tc('brandTagline')} />
        </div>

        {/* Desktop navigation with CSS-only mega menu */}
        <nav aria-label={tc('menu')} className="hidden lg:block">
          <ul className="flex items-center">
            {nav.map((item) => {
              const isProducts = item.href === '/products';
              const hasPanel = isProducts || item.children.length > 0;
              return (
                <li key={item.id} className="group/item">
                  <SmartLink href={item.href} className={navLink}>
                    {item.label}
                    {hasPanel ? (
                      <ChevronDown
                        className="size-3.5 opacity-60 transition-transform duration-200 group-hover/item:rotate-180"
                        aria-hidden="true"
                      />
                    ) : null}
                  </SmartLink>
                  {isProducts ? (
                    <div className={megaPanel}>
                      <div className="container grid grid-cols-[0.9fr_2.1fr] gap-12 py-10">
                        <div>
                          <p className="eyebrow mb-3">{t('megaProductsTitle')}</p>
                          <p className="max-w-xs font-display text-2xl leading-snug">
                            {t('megaProductsText')}
                          </p>
                          <Link
                            href="/products"
                            className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold underline decoration-brand underline-offset-[6px]"
                          >
                            {t('allProducts')}
                            <ArrowUpRight className="size-4" aria-hidden="true" />
                          </Link>
                        </div>
                        <ul className="grid grid-cols-3 gap-x-8 gap-y-1">
                          {categories.map((category) => (
                            <li key={category.id}>
                              <Link
                                href={`/products/${category.slug}`}
                                className="flex items-baseline justify-between gap-3 border-b border-border/70 py-3 transition-colors hover:border-foreground"
                              >
                                <span className="font-medium">{category.name}</span>
                                {category.moq ? (
                                  <span className="text-xs tabular-nums text-muted-foreground">
                                    MOQ {category.moq}
                                  </span>
                                ) : null}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : item.children.length > 0 ? (
                    <div className={megaPanel}>
                      <div className="container py-10">
                        <p className="eyebrow mb-5">{t('megaBuyersTitle')}</p>
                        <ul className="grid grid-cols-3 gap-x-10 gap-y-2 xl:grid-cols-5">
                          {item.children.map((child) => (
                            <li key={child.id}>
                              <SmartLink
                                href={child.href}
                                className="group/link block border-t border-border py-4 transition-colors hover:border-foreground"
                              >
                                <span className="flex items-center justify-between gap-2 font-display text-xl">
                                  {child.label}
                                  <ArrowUpRight
                                    className="size-4 opacity-0 transition-opacity group-hover/link:opacity-100"
                                    aria-hidden="true"
                                  />
                                </span>
                                {child.description ? (
                                  <span className="mt-1.5 block text-sm leading-snug text-muted-foreground">
                                    {child.description}
                                  </span>
                                ) : null}
                              </SmartLink>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-1 lg:gap-2">
          <LanguageSwitcher className="hidden md:flex" />
          <HeaderActions
            labels={{ search: tc('search'), cart: tc('cart'), account: tc('account'), signIn: tc('signIn') }}
          />
          <Button asChild variant="brand" size="sm" className="ml-1 hidden xl:inline-flex">
            <Link href="/bulk-order#quote">{tc('getBulkQuote')}</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
