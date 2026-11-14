import { Reveal } from '@/components/motion';
import { sanitizeRichText } from '@/lib/sanitize';
import { cn } from '@/lib/utils';
import { ButtonLink, SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import type { HeadingProps, RichTextProps } from './schema';

export function RichText({ block, props, ctx }: BlockProps<RichTextProps>) {
  const html = sanitizeRichText(props.html);
  if (!html) return null;
  return (
    <div className="container">
      <Reveal disabled={ctx.isFirst || block.animation === 'none'}>
        <div
          className={cn(
            'prose-site',
            props.width === 'narrow' && 'max-w-3xl',
            block.style.align === 'center' && 'mx-auto',
          )}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </Reveal>
    </div>
  );
}

export function Heading({ block, props, ctx, updatedAt }: BlockProps<HeadingProps> & { updatedAt?: string }) {
  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.text}
        as={props.level}
        align={block.style.align}
        animate={!ctx.isFirst && block.animation !== 'none'}
      >
        {props.showUpdated && updatedAt ? (
          <p className="mt-4 text-sm text-muted-foreground">{updatedAt}</p>
        ) : null}
        {props.cta.label ? (
          <div className="mt-7">
            <ButtonLink link={props.cta} variant="default" />
          </div>
        ) : null}
      </SectionHeading>
    </div>
  );
}
