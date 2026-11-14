import { Phone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Reveal, SplitText } from '@/components/motion';
import { Button } from '@/components/ui/button';
import { cn, telLink, whatsappLink } from '@/lib/utils';
import { WhatsAppIcon } from '../shared/icons';
import { ButtonLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { CtaBannerProps } from './schema';

export async function CtaBanner({ block, props, ctx }: BlockProps<CtaBannerProps>) {
  const t = await getTranslations('common');
  const { contact, brand } = ctx.settings;
  const off = ctx.isFirst || block.animation === 'none';
  const onBrand = block.style.background === 'brand';
  const center = block.style.align === 'center';
  return (
    <div className={cn('container', center && 'text-center')}>
      <h2 className={cn('max-w-[20ch] text-display-xl', center && 'mx-auto')}>
        <SplitText text={props.title} disabled={off} />
      </h2>
      <Reveal disabled={off} delay={0.1}>
        {props.text ? (
          <p
            className={cn(
              'mt-5 max-w-xl text-lg leading-relaxed',
              onBrand ? 'text-ink/80' : 'text-muted-foreground',
              center && 'mx-auto',
            )}
          >
            {props.text}
          </p>
        ) : null}
        <div className={cn('mt-9 flex flex-wrap items-center gap-3', center && 'justify-center')}>
          <ButtonLink link={props.primaryCta} variant={onBrand ? 'default' : 'brand'} size="xl" magnetic />
          <ButtonLink
            link={props.secondaryCta}
            variant="outline"
            size="xl"
            arrow={false}
            className={onBrand ? 'border-ink/40 hover:border-ink' : undefined}
          />
          {props.showWhatsApp && contact.whatsapp ? (
            <Button
              asChild
              variant="outline"
              size="xl"
              className={onBrand ? 'border-ink/40 hover:border-ink' : undefined}
            >
              <a
                href={whatsappLink(contact.whatsapp, t('whatsappPrefill', { brand: brand.name }))}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon className="size-5" />
                {t('whatsapp')}
              </a>
            </Button>
          ) : null}
          {props.showPhone && contact.phone ? (
            <Button asChild variant="ghost" size="xl">
              <a href={telLink(contact.phone)}>
                <Phone aria-hidden="true" />
                {contact.phone}
              </a>
            </Button>
          ) : null}
        </div>
      </Reveal>
    </div>
  );
}
