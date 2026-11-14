import { ArrowUpRight, MapPin } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion';
import { Button } from '@/components/ui/button';
import { pick } from '@/lib/i18n/routing';
import { ContactDetails, fullAddress, mapsSearchUrl } from '../contact-form/ContactDetails';
import { SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import { MapEmbed } from './MapEmbed';
import type { MapProps } from './schema';

const EMBED_HOSTS = new Set(['www.google.com', 'google.com', 'maps.google.com']);

/**
 * Accepts either the embed URL or the whole <iframe …> snippet Google gives you, and
 * returns a URL only when it really is a Google Maps embed (nothing else may be framed).
 */
export function googleMapsEmbedSrc(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = (/src=["']([^"']+)["']/.exec(value)?.[1] ?? value).trim().replace(/&amp;/g, '&');
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !EMBED_HOSTS.has(url.hostname) || !url.pathname.startsWith('/maps')) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * MAP — address and hours are plain server HTML from Site settings; the Google embed is a
 * client facade (MapEmbed) so no third-party request happens on page load. When no embed
 * URL is configured the map column is replaced by an "Open in Google Maps" card.
 */
export async function MapBlock({ block, props, ctx }: BlockProps<MapProps>) {
  const { settings, locale } = ctx;
  const t = await getTranslations('forms');
  const src = googleMapsEmbedSrc(settings.contact.map_embed_url);
  const address = fullAddress(settings.contact);
  const hours = pick(locale, settings.contact.hours_en, settings.contact.hours_hi);
  const off = ctx.isFirst || block.animation === 'none';

  return (
    <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
      <div>
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          as={ctx.isFirst ? 'h1' : 'h2'}
          animate={!ctx.isFirst}
        />
        <Reveal disabled={off} delay={0.1} className="mt-8">
          {props.showDetails ? (
            <ContactDetails settings={settings} locale={locale} showDirections={Boolean(src)} />
          ) : (
            <dl className="space-y-5">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('contact.address')}
                </dt>
                <dd className="mt-1">
                  <address className="not-italic leading-relaxed">{address}</address>
                </dd>
              </div>
              {hours ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('contact.hours')}
                  </dt>
                  <dd className="mt-1">{hours}</dd>
                </div>
              ) : null}
            </dl>
          )}
        </Reveal>
      </div>
      <Reveal disabled={off} speed={block.animationSpeed} delay={block.animationDelay}>
        {src ? (
          <MapEmbed
            src={src}
            title={t('blocks.map.frameTitle', { brand: settings.brand.name })}
            loadLabel={t('blocks.map.load')}
            note={t('blocks.map.note')}
          />
        ) : (
          <div className="texture-twill grid aspect-[4/3] place-items-center rounded-xl border border-border bg-paper-200 p-6 text-center text-ink lg:aspect-auto lg:h-full lg:min-h-[22rem]">
            <div>
              <MapPin className="mx-auto size-8 text-brand-strong" strokeWidth={1.5} aria-hidden="true" />
              <p className="mx-auto mt-4 max-w-xs leading-relaxed">{address}</p>
              {settings.isPlaceholder ? null : (
                <Button asChild className="mt-5 bg-ink text-paper hover:bg-ink/90">
                  <a href={mapsSearchUrl(settings)} target="_blank" rel="noopener noreferrer">
                    {t('contact.directions')}
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </Reveal>
    </div>
  );
}
