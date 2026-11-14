import { Check } from 'lucide-react';
import { ImageMask, Parallax, Reveal } from '@/components/motion';
import { sanitizeRichText } from '@/lib/sanitize';
import { cn } from '@/lib/utils';
import { ButtonLink, SectionHeading, TextLink } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import type { ImageTextProps } from './schema';

const RATIO = { portrait: 'aspect-[4/5]', landscape: 'aspect-[4/3]', square: 'aspect-square' } as const;

export function ImageText({ block, props, ctx }: BlockProps<ImageTextProps>) {
  const off = ctx.isFirst || block.animation === 'none';
  const sizes = '(min-width: 1024px) 46vw, 92vw';
  const frame = cn('rounded-xl', RATIO[props.imageRatio]);
  const image = <SiteImage image={props.image} sizes={sizes} priority={ctx.isFirst} />;
  const bullets = props.bullets.filter((b) => b.text);
  const html = sanitizeRichText(props.body);

  const media =
    block.animation === 'parallax' && !off ? (
      <Parallax className={frame}>{image}</Parallax>
    ) : block.animation === 'mask-reveal' && !off ? (
      <ImageMask className={frame} speed={block.animationSpeed} delay={block.animationDelay}>
        <div className="relative h-full w-full">{image}</div>
      </ImageMask>
    ) : (
      <div className={cn('relative overflow-hidden', frame)}>{image}</div>
    );

  return (
    <div className="container grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
      <div className={cn(props.imagePosition === 'left' ? 'lg:order-1' : 'lg:order-2')}>{media}</div>
      <div className={cn(props.imagePosition === 'left' ? 'lg:order-2' : 'lg:order-1')}>
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          animate={!off}
          as={ctx.isFirst ? 'h1' : 'h2'}
        />
        <Reveal disabled={off} delay={0.1}>
          {html ? <div className="prose-site mt-6" dangerouslySetInnerHTML={{ __html: html }} /> : null}
          {bullets.length > 0 ? (
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {bullets.map((bullet) => (
                <li key={bullet.text} className="flex items-start gap-2.5 text-[0.9375rem]">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-brand-strong [.section-ink_&]:text-brand"
                    aria-hidden="true"
                  />
                  {bullet.text}
                </li>
              ))}
            </ul>
          ) : null}
          {props.primaryCta.label || props.secondaryLink.label ? (
            <div className="mt-8 flex flex-wrap items-center gap-5">
              <ButtonLink link={props.primaryCta} variant="default" />
              <TextLink link={props.secondaryLink} />
            </div>
          ) : null}
        </Reveal>
      </div>
    </div>
  );
}
