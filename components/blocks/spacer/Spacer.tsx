import { cn } from '@/lib/utils';
import type { BlockProps } from '../types';
import type { SpacerProps } from './schema';

/** Fluid heights: a spacer should shrink on phones just like the section spacing does. */
const SIZE: Record<SpacerProps['size'], string> = {
  sm: 'h-[clamp(1rem,2.5vw,2rem)]',
  md: 'h-[clamp(2rem,5vw,4rem)]',
  lg: 'h-[clamp(3rem,8vw,7rem)]',
  xl: 'h-[clamp(4.5rem,12vw,11rem)]',
};

export function Spacer({ props }: BlockProps<SpacerProps>) {
  if (props.line === 'none') return <div aria-hidden="true" className={SIZE[props.size]} />;
  return (
    <div className={cn('container flex items-center', SIZE[props.size])}>
      <div
        role="separator"
        className={cn('w-full', props.line === 'stitch' ? 'stitch text-foreground' : 'h-px bg-border')}
      />
    </div>
  );
}
