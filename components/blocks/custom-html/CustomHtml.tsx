import { Reveal } from '@/components/motion';
import { sanitizeCustomHtml } from '@/lib/sanitize';
import type { BlockProps } from '../types';
import type { CustomHtmlProps } from './schema';

/**
 * CUSTOM HTML (admin-only in the editor). The markup is sanitised again on every render,
 * so even a row edited directly in the database can never inject a script.
 */
export function CustomHtml({ block, props, ctx }: BlockProps<CustomHtmlProps>) {
  const html = sanitizeCustomHtml(props.html);
  if (!html) return null;
  return (
    <Reveal
      disabled={ctx.isFirst || block.animation === 'none'}
      speed={block.animationSpeed}
      delay={block.animationDelay}
      className={props.contained ? 'container' : undefined}
    >
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </Reveal>
  );
}
