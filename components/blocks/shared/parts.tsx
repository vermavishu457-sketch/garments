import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Magnetic, Reveal, SplitText, Stagger } from '@/components/motion';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Link } from '@/lib/i18n/navigation';
import type { AnimationPreset, BlockAlign, BlockInstance, LinkValue } from '@/lib/pagebuilder/types';
import { cn } from '@/lib/utils';

/** True for absolute / protocol links that must not go through the locale-aware <Link>. */
export function isExternalHref(href: string): boolean {
  return /^(https?:|mailto:|tel:|whatsapp:|#)/.test(href);
}

/** Locale-aware link for internal paths, plain <a> for external / tel / mailto / anchors. */
export function SmartLink({
  href,
  children,
  className,
  prefetch,
  ...rest
}: {
  href: string;
  children: ReactNode;
  className?: string;
  'data-cursor'?: string;
  'aria-label'?: string;
  /** false → do not prefetch (use for long lists of navigation links) */
  prefetch?: boolean;
}) {
  if (!href) return <span className={className}>{children}</span>;
  if (isExternalHref(href)) {
    const newTab = href.startsWith('http');
    return (
      <a
        href={href}
        className={className}
        {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        {...rest}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className} prefetch={prefetch} {...rest}>
      {children}
    </Link>
  );
}

export function ButtonLink({
  link,
  variant = 'brand',
  size = 'lg',
  magnetic = false,
  arrow = true,
  className,
}: {
  link: LinkValue | null | undefined;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  magnetic?: boolean;
  arrow?: boolean;
  className?: string;
}) {
  if (!link?.label || !link.href) return null;
  const button = (
    <Button asChild variant={variant} size={size} className={className}>
      <SmartLink href={link.href}>
        {link.label}
        {arrow ? <ArrowRight aria-hidden="true" /> : null}
      </SmartLink>
    </Button>
  );
  return magnetic ? <Magnetic>{button}</Magnetic> : button;
}

export function TextLink({ link, className }: { link: LinkValue | null | undefined; className?: string }) {
  if (!link?.label || !link.href) return null;
  return (
    <SmartLink
      href={link.href}
      className={cn(
        'group inline-flex items-center gap-1.5 text-sm font-semibold underline decoration-foreground/30 underline-offset-[6px] transition-colors hover:decoration-brand',
        className,
      )}
    >
      {link.label}
      <ArrowUpRight
        className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </SmartLink>
  );
}

/** Eyebrow + heading + intro used at the top of most sections. */
export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = 'left',
  as: Tag = 'h2',
  animate = true,
  className,
  children,
}: {
  eyebrow?: string;
  title?: string;
  intro?: string;
  align?: BlockAlign;
  as?: 'h1' | 'h2' | 'h3';
  animate?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  if (!eyebrow && !title && !intro && !children) return null;
  return (
    <div className={cn('max-w-3xl', align === 'center' && 'mx-auto text-center', className)}>
      {eyebrow ? (
        <p className={cn('eyebrow mb-4', align === 'center' && 'justify-center')}>{eyebrow}</p>
      ) : null}
      {title ? (
        <Tag className={cn(Tag === 'h1' ? 'text-display-xl' : 'text-display-lg')}>
          <SplitText text={title} disabled={!animate} />
        </Tag>
      ) : null}
      {intro ? (
        <Reveal disabled={!animate} delay={0.1}>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">{intro}</p>
        </Reveal>
      ) : null}
      {children}
    </div>
  );
}

/**
 * Applies the block's chosen animation preset to a wrapper using the motion primitives.
 * Presets a block does not specifically implement fall back to fade-up. Disabled for the
 * first block on a page (LCP) and when the preset is "none".
 */
export function BlockMotion({
  block,
  disabled,
  children,
  className,
  as = 'div',
}: {
  block: Pick<BlockInstance, 'animation' | 'animationSpeed' | 'animationDelay'>;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  as?: 'div' | 'ul' | 'ol' | 'dl';
}) {
  const preset: AnimationPreset = disabled ? 'none' : block.animation;
  if (preset === 'none') {
    const Tag = as;
    return <Tag className={className}>{children}</Tag>;
  }
  const common = { className, speed: block.animationSpeed, delay: block.animationDelay, as } as const;
  if (preset === 'stagger') return <Stagger {...common}>{children}</Stagger>;
  return <Reveal {...common}>{children}</Reveal>;
}

export function motionOff(block: Pick<BlockInstance, 'animation'>, isFirst: boolean): boolean {
  return isFirst || block.animation === 'none';
}
