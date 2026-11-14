import { Check } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion';
import { isRecord, whatsappLink } from '@/lib/utils';
import { WhatsAppIcon } from '../shared/icons';
import { SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';

import type { QuoteFormProps } from './schema';
import { QuoteWizardLazy } from './QuoteWizardLazy';

/**
 * QUOTE FORM (RFQ) — heading and "what you get" list are server HTML; the
 * multi-step form is one client island. The page stays static: the wizard
 * fetches anything personal (signed-in details, bulk cart, ?product=) itself.
 */
export async function QuoteForm({ block, props, ctx }: BlockProps<QuoteFormProps>) {
  const [t, messages] = await Promise.all([getTranslations('b2b.rfq'), getMessages()]);
  const { settings } = ctx;
  const b2b = isRecord(messages.b2b) ? messages.b2b : {};
  const formId = `rfq-${block.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const points = [
    t('aside.point1'),
    t('aside.point2', { days: settings.commerce.quote_validity_days }),
    t('aside.point3'),
    t('aside.point4'),
  ];

  return (
    <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.4fr] lg:gap-16">
      <div className="lg:sticky lg:top-[calc(var(--header-h,5rem)+1.5rem)] lg:self-start">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          as={ctx.isFirst ? 'h1' : 'h2'}
          animate={!ctx.isFirst}
        />
        <ul className="mt-8 space-y-3 text-[0.9375rem]">
          {points.map((point) => (
            <li key={point} className="flex gap-3">
              <Check className="mt-0.5 size-4 shrink-0 text-brand-strong" aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
        {settings.contact.whatsapp ? (
          <p className="mt-8 text-sm text-muted-foreground">
            {t('aside.prefer')}{' '}
            <a
              href={whatsappLink(
                settings.contact.whatsapp,
                t('aside.whatsappText', { brand: settings.brand.name }),
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-brand"
            >
              <WhatsAppIcon className="size-4" />
              {t('aside.whatsapp')}
            </a>
          </p>
        ) : null}
      </div>

      <Reveal
        disabled={ctx.isFirst || block.animation === 'none'}
        speed={block.animationSpeed}
        delay={block.animationDelay}
      >
        {/* Only the strings the wizard needs: a nested provider replaces the parent's messages. */}
        <NextIntlClientProvider messages={{ b2b: { rfq: isRecord(b2b.rfq) ? b2b.rfq : {} } }}>
          <QuoteWizardLazy
            formId={formId}
            locale={ctx.locale}
            brandName={settings.brand.name}
            whatsappNumber={settings.contact.whatsapp}
            customizationMinQty={settings.customization.min_qty}
            validityDays={settings.commerce.quote_validity_days}
          />
        </NextIntlClientProvider>
        <noscript>
          <p className="mt-4 rounded-lg border border-border bg-card p-4 text-sm">{t('noscript')}</p>
        </noscript>
      </Reveal>
    </div>
  );
}
