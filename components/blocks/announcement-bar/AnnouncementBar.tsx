import { ArrowUpRight, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SmartLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { AnnouncementBarProps } from './schema';

/** Fixed colour pairs (not the section tokens) so the strip reads the same on any background. AA contrast. */
const TONE: Record<AnnouncementBarProps['tone'], string> = {
  ink: 'bg-ink text-paper',
  brand: 'bg-brand text-brand-foreground',
  soft: 'bg-brand-soft text-ink',
  notice: 'border-y border-amber-300 bg-amber-50 text-amber-950',
};

/** Inline announcement strip (the site-wide bar above the header is a Site setting, not this block). */
export function AnnouncementBar({ block, props }: BlockProps<AnnouncementBarProps>) {
  if (!props.text) return null;
  const notice = props.tone === 'notice';
  return (
    <div className={TONE[props.tone]} role={notice ? 'note' : undefined}>
      <div
        className={cn(
          'container flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm font-medium leading-snug',
          block.style.align === 'center' || !notice ? 'justify-center text-center' : 'justify-start',
        )}
      >
        {notice ? <Info className="size-4 shrink-0" aria-hidden="true" /> : null}
        <p className={cn(notice && 'min-w-0 flex-1 basis-64')}>{props.text}</p>
        {props.link.label && props.link.href ? (
          <SmartLink
            href={props.link.href}
            className="inline-flex min-h-11 items-center gap-1 font-semibold underline underline-offset-4 lg:min-h-0"
          >
            {props.link.label}
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </SmartLink>
        ) : null}
      </div>
    </div>
  );
}
