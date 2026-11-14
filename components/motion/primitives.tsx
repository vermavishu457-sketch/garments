/**
 * Motion primitives. These are SERVER components: they render ordinary, fully
 * visible HTML plus `data-motion` attributes and ship no JavaScript of their own.
 * The desktop engine (./engine.ts, lazy, desktop-only) enhances them; phones get
 * the optional CSS-only fade from globals.css. Text always stays in the DOM.
 *
 * Every primitive accepts `disabled` (renders with no motion attributes).
 * Pass `lcp` on anything that is, or contains, the LCP element: it opts out of
 * even the CSS-only mobile fade so the LCP paint is never delayed.
 */
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type MotionSpeed = 'slow' | 'normal' | 'fast';

type BaseProps = {
  children?: ReactNode;
  className?: string;
  as?: ElementType;
  disabled?: boolean;
  lcp?: boolean;
  /** seconds, clamped to 0–0.6 by the engine */
  delay?: number;
  speed?: MotionSpeed;
  id?: string;
  style?: CSSProperties;
};

function motionAttrs(type: string, { disabled, lcp, delay, speed }: BaseProps) {
  if (disabled) return {};
  return {
    'data-motion': type,
    ...(lcp ? { 'data-motion-lcp': '' } : {}),
    ...(delay ? { 'data-motion-delay': String(delay) } : {}),
    ...(speed && speed !== 'normal' ? { 'data-motion-speed': speed } : {}),
  };
}

/** Fade + translate up when scrolled into view. */
export function Reveal({ as: Tag = 'div', children, className, id, style, ...rest }: BaseProps) {
  return (
    <Tag id={id} style={style} className={className} {...motionAttrs('fade-up', rest)}>
      {children}
    </Tag>
  );
}

/** Children (or descendants marked `data-motion-item`) reveal one after another. */
export function Stagger({ as: Tag = 'div', children, className, id, style, ...rest }: BaseProps) {
  return (
    <Tag id={id} style={style} className={className} {...motionAttrs('stagger', rest)}>
      {children}
    </Tag>
  );
}

/**
 * Headline reveal by word. The words are real text nodes separated by real
 * spaces, so crawlers and screen readers read the sentence normally.
 */
export function SplitText({
  text,
  as: Tag = 'span',
  className,
  ...rest
}: Omit<BaseProps, 'children'> & { text: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <Tag className={className} {...motionAttrs('split', rest)}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`}>
          <span className="split-word">
            <span>{word}</span>
          </span>
          {i < words.length - 1 ? ' ' : null}
        </span>
      ))}
    </Tag>
  );
}

/** Number that counts up on desktop. The final value is what the server renders. */
export function CountUp({
  value,
  locale = 'en',
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
  disabled,
}: {
  value: number;
  locale?: 'en' | 'hi';
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  disabled?: boolean;
}) {
  // Latin digits in both languages keep the figures instantly readable for every buyer.
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return (
    <span className={cn('inline-flex items-baseline tabular-nums', className)} lang={locale}>
      {prefix}
      <span
        className="inline-block text-left"
        {...(disabled
          ? {}
          : {
              'data-motion': 'counter',
              'data-value': String(value),
              'data-decimals': String(decimals),
              'data-locale': 'en-IN',
            })}
      >
        {formatted}
      </span>
      {suffix}
    </span>
  );
}

/**
 * Infinite marquee — CSS only on every device (no JS). The duplicate track is
 * aria-hidden; reduced-motion users get a normal scrollable row.
 */
export function Marquee({
  children,
  className,
  durationSeconds = 40,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  durationSeconds?: number;
  disabled?: boolean;
}) {
  if (disabled) return <div className={cn('flex flex-wrap items-center gap-10', className)}>{children}</div>;
  const duration = Math.min(Math.max(durationSeconds, 15), 90);
  return (
    <div
      className={cn('marquee', className)}
      style={{ '--marquee-duration': `${duration}s` } as CSSProperties}
    >
      <div className="marquee__track">
        <div className="flex shrink-0 items-center gap-12 pr-12">{children}</div>
        <div className="flex shrink-0 items-center gap-12 pr-12" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Parallax media frame. Children fill a slightly taller inner layer that drifts
 * on scroll (transform only). `speed` = total travel in % (2–24).
 */
export function Parallax({
  children,
  className,
  speed = 12,
  disabled,
  lcp,
}: {
  children: ReactNode;
  className?: string;
  speed?: number;
  disabled?: boolean;
  lcp?: boolean;
}) {
  return (
    <div
      className={cn('relative overflow-hidden', className)}
      {...(disabled ? {} : { 'data-motion': 'parallax', 'data-speed': String(speed) })}
      {...(lcp ? { 'data-motion-lcp': '' } : {})}
    >
      <div data-parallax-target className="absolute -inset-y-[8%] inset-x-0">
        {children}
      </div>
    </div>
  );
}

/** Image mask reveal: a cover wipes away (scaleY) while the media settles (scale). Transform only. */
export function ImageMask({
  children,
  className,
  coverClassName,
  ...rest
}: BaseProps & { coverClassName?: string }) {
  return (
    <div className={cn('relative overflow-hidden', className)} {...motionAttrs('mask-reveal', rest)}>
      <div data-mask-media className="h-full w-full">
        {children}
      </div>
      {/* invisible by default (opacity 0); the engine turns it into the wipe on desktop */}
      <div
        data-mask-cover
        aria-hidden="true"
        className={cn('pointer-events-none absolute inset-0 bg-background opacity-0', coverClassName)}
      />
    </div>
  );
}

/** Hover-depth card (desktop only). */
export function Tilt({ as: Tag = 'div', children, className, disabled }: BaseProps) {
  return (
    <Tag className={className} {...(disabled ? {} : { 'data-motion': 'tilt' })}>
      {children}
    </Tag>
  );
}

/** Wrap a button/link to make it follow the pointer slightly (desktop only). */
export function Magnetic({ as: Tag = 'span', children, className, disabled }: BaseProps) {
  return (
    <Tag className={cn('inline-block', className)} {...(disabled ? {} : { 'data-motion': 'magnetic' })}>
      {children}
    </Tag>
  );
}

/**
 * Scroll-pinned storytelling ("From fabric roll to finished garment").
 * Markup contract used by the engine:
 *   [data-motion="pinned-scroll"] > [data-pin-stage] > [data-pin-panel]×N
 *   optional [data-pin-step]×N (gets data-active) and [data-pin-progress] (scaleX).
 * Without the engine the panels simply stack — nothing is hidden.
 */
export function PinnedStory({
  children,
  className,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div className={className} {...(disabled ? {} : { 'data-motion': 'pinned-scroll' })}>
      {children}
    </div>
  );
}

/**
 * Horizontal showcase. Default (mobile / no JS): a swipeable CSS scroll-snap rail.
 * Desktop engine: the section pins and the track translates with vertical scroll.
 */
export function HorizontalScroll({
  children,
  className,
  trackClassName,
  disabled,
  label,
}: {
  children: ReactNode;
  className?: string;
  trackClassName?: string;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className={cn('hs', className)} {...(disabled ? {} : { 'data-motion': 'horizontal-scroll' })}>
      <div data-hs-track role="list" aria-label={label} className={cn('hs__track', trackClassName)}>
        {children}
      </div>
    </div>
  );
}
