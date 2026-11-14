import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SiteImage } from '@/components/blocks/shared/SiteImage';
import {
  CountUp,
  HorizontalScroll,
  ImageMask,
  Magnetic,
  Marquee,
  Parallax,
  PinnedStory,
  Reveal,
  SplitText,
  Stagger,
  Tilt,
} from '@/components/motion';
import { HeroFabric } from '@/components/motion/HeroFabric';
import { MotionRuntime } from '@/components/motion/MotionRuntime';
import { Button } from '@/components/ui/button';
import { noindexMetadata } from '@/lib/seo/metadata';
import { cn } from '@/lib/utils';

/**
 * /dev/motion — a Storybook-style reference for every motion primitive.
 * Developer page: English only, noindex, outside the (public) layout (so it mounts its
 * own <MotionRuntime />). Each demo sits below the fold with real scroll distance
 * between them, because the engine deliberately leaves anything that is already in the
 * viewport untouched (that rule is what protects the LCP element on real pages).
 */
export const metadata: Metadata = noindexMetadata('Motion primitives');

const placeholder = (name: string, alt: string) => ({ url: `/placeholders/${name}.svg`, alt });

/*
 * Engine on/off badge without JavaScript: the same media query that gates all animation
 * code (use-desktop-motion.ts), written as literal Tailwind variants so the classes are generated.
 */
const ENGINE_ON =
  'hidden rounded-full bg-success px-3 py-1 text-white [@media(min-width:1024px)_and_(pointer:fine)_and_(prefers-reduced-motion:no-preference)]:inline';
const ENGINE_OFF =
  'rounded-full bg-ink px-3 py-1 text-paper [@media(min-width:1024px)_and_(pointer:fine)_and_(prefers-reduced-motion:no-preference)]:hidden';

const DEMOS = [
  ['reveal', 'Reveal'],
  ['stagger', 'Stagger'],
  ['split-text', 'SplitText'],
  ['count-up', 'CountUp'],
  ['marquee', 'Marquee'],
  ['parallax', 'Parallax'],
  ['image-mask', 'ImageMask'],
  ['tilt', 'Tilt'],
  ['magnetic', 'Magnetic'],
  ['cursor', 'Custom cursor'],
  ['pinned-story', 'PinnedStory'],
  ['horizontal-scroll', 'HorizontalScroll'],
  ['hero-fabric', 'HeroFabric'],
] as const;

function Demo({
  id,
  usage,
  desktop,
  mobile,
  dark = false,
  bleed,
  children,
}: {
  id: (typeof DEMOS)[number][0];
  usage: string;
  desktop: string;
  mobile: string;
  dark?: boolean;
  /** rendered full-width below the notes (for demos that manage their own container) */
  bleed?: ReactNode;
  children?: ReactNode;
}) {
  const index = DEMOS.findIndex(([key]) => key === id);
  return (
    <section id={id} className={cn('border-t border-border py-section', dark && 'section-ink')}>
      <div className="container">
        <div className="mb-10 grid gap-6 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className="font-mono text-xs text-muted-foreground">
              {String(index + 1).padStart(2, '0')} / {DEMOS.length}
            </p>
            <h2 className="mt-2 text-display-md">{DEMOS[index]![1]}</h2>
            <pre className="mt-4 overflow-x-auto rounded-md border border-border bg-card p-3 font-mono text-xs leading-relaxed text-card-foreground">
              {usage}
            </pre>
          </div>
          <dl className="space-y-4 text-sm leading-relaxed">
            <div>
              <dt className="font-semibold">Desktop (≥1024px, fine pointer, motion allowed)</dt>
              <dd className="mt-1 text-muted-foreground">{desktop}</dd>
            </div>
            <div>
              <dt className="font-semibold">Mobile / touch / reduced motion</dt>
              <dd className="mt-1 text-muted-foreground">{mobile}</dd>
            </div>
          </dl>
        </div>
        {children}
      </div>
      {bleed}
    </section>
  );
}

const Tile = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    className={cn(
      'grid min-h-32 place-items-center rounded-xl border border-border bg-card p-6 text-center text-sm font-medium text-card-foreground',
      className,
    )}
  >
    {children}
  </div>
);

const STORY = [
  ['Cutting', 'process-3'],
  ['Stitching', 'process-4'],
  ['Quality check', 'process-5'],
  ['Packing', 'process-6'],
] as const;

export default async function MotionDevPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <>
      {/* same height as the real site header: pinned demos start below it, exactly as on public pages */}
      <header className="sticky top-0 z-30 flex h-header items-center border-b border-border bg-background/95 backdrop-blur">
        <div className="container flex items-center justify-between gap-6">
          <p className="font-display text-lg">Motion primitives</p>
          <p className="font-mono text-xs">
            <span className={ENGINE_ON}>engine: on (desktop motion)</span>
            <span className={ENGINE_OFF}>engine: off (static HTML + CSS only)</span>
          </p>
        </div>
      </header>

      <main>
        {/* Intro fills the first screen on purpose, so every demo starts below the fold. */}
        <section className="container flex min-h-[calc(100vh-var(--header-h))] flex-col justify-center py-section-sm">
          <p className="eyebrow mb-5">components/motion</p>
          <h1 className="max-w-[16ch] text-display-xl">Desktop gets the show. Mobile gets speed.</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Every primitive below is a server component that renders ordinary, fully visible HTML with a{' '}
            <code className="font-mono text-sm">data-motion</code> attribute. On qualifying desktops the
            engine (GSAP, ScrollTrigger, Lenis smooth scroll) is imported after the page is idle and enhances
            that markup. Phones, touch devices and reduced-motion users download none of it. Scroll to trigger
            each demo; reload to replay. Elements already on screen when the engine starts are never animated.
          </p>
          <ol className="mt-10 grid max-w-3xl grid-cols-2 gap-x-8 gap-y-1 font-mono text-sm sm:grid-cols-3">
            {DEMOS.map(([id, name], i) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="inline-flex min-h-11 items-center gap-3 hover:text-brand-strong"
                >
                  <span className="text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                  {name}
                </a>
              </li>
            ))}
          </ol>
          <p className="mt-10 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Proof that mobile ships no animation JavaScript:{' '}
            <code className="font-mono">npm run perf:mobile-bundle</code>. Lighthouse budgets (LCP, TBT, CLS):{' '}
            <code className="font-mono">npm run lhci</code>.
          </p>
        </section>

        <Demo
          id="reveal"
          usage={'<Reveal delay={0.1} speed="slow">…</Reveal>'}
          desktop="Fades in and rises 36px when it scrolls into view. Delay is clamped to 0–0.6s; speed is slow / normal / fast."
          mobile="Visible immediately. Browsers with scroll-driven CSS get a short CSS-only fade; nothing else runs."
        >
          <div className="grid gap-4 md:grid-cols-3">
            <Reveal speed="fast">
              <Tile>speed=&quot;fast&quot;</Tile>
            </Reveal>
            <Reveal delay={0.15}>
              <Tile>delay 0.15s</Tile>
            </Reveal>
            <Reveal delay={0.3} speed="slow">
              <Tile>delay 0.3s, speed=&quot;slow&quot;</Tile>
            </Reveal>
          </div>
        </Demo>

        <Demo
          id="stagger"
          usage={'<Stagger as="ul">{items.map(…)}</Stagger>'}
          desktop="Direct children (or descendants marked data-motion-item) rise one after another; the total stagger is capped at 0.6s."
          mobile="The wrapper fades as one piece with CSS, or simply appears. No per-item work."
        >
          <Stagger as="ul" className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i}>
                <Tile>Item {i + 1}</Tile>
              </li>
            ))}
          </Stagger>
        </Demo>

        <Demo
          id="split-text"
          dark
          usage={'<h2><SplitText text="From fabric roll to finished garment" /></h2>'}
          desktop="Words slide up from behind a clip, staggered. Each word is a real text node separated by real spaces."
          mobile="Plain headline. Crawlers and screen readers always read one normal sentence."
        >
          <p className="max-w-[18ch] font-display text-display-xl">
            <SplitText text="From fabric roll to finished garment" />
          </p>
        </Demo>

        <Demo
          id="count-up"
          usage={'<CountUp value={50000} suffix="+" />'}
          desktop="Counts from 0 to the value once in view. The final width is reserved first, so digits never shift the layout."
          mobile="The server-rendered final number, formatted with Indian digit grouping."
        >
          <dl className="grid gap-8 sm:grid-cols-3">
            {[
              { value: 12, suffix: '+', label: 'demo figure' },
              { value: 50000, suffix: '+', label: 'demo figure' },
              { value: 2.5, suffix: ' lakh', label: 'demo figure, 1 decimal', decimals: 1 },
            ].map((stat) => (
              <div key={stat.value} className="flex flex-col-reverse border-l border-border pl-5">
                <dt className="mt-3 text-sm text-muted-foreground">{stat.label}</dt>
                <dd className="font-display text-[clamp(2.2rem,4vw,3.5rem)] leading-none">
                  <CountUp value={stat.value} suffix={stat.suffix} decimals={stat.decimals ?? 0} />
                </dd>
              </div>
            ))}
          </dl>
        </Demo>

        <Demo
          id="marquee"
          usage={'<Marquee durationSeconds={30}>{items}</Marquee>'}
          desktop="Infinite CSS loop (transform only). Pauses on hover and keyboard focus. No JavaScript."
          mobile="Same CSS loop. With reduced motion it becomes a normal, scrollable row and the duplicate track is removed."
          bleed={
            <Marquee durationSeconds={30}>
              {['Cotton jersey', 'Pique', 'Fleece', 'French terry', 'Dri-fit', 'Lycra blends'].map((item) => (
                <span
                  key={item}
                  className="flex items-center gap-12 whitespace-nowrap font-display text-[clamp(1.75rem,3.2vw,3rem)] leading-none"
                >
                  {item}
                  <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
                </span>
              ))}
            </Marquee>
          }
        />

        <Demo
          id="parallax"
          usage={'<Parallax speed={16} className="aspect-[21/9]">…image…</Parallax>'}
          desktop="The media layer (8% taller than its frame) drifts with scroll, scrubbed by ScrollTrigger. speed = total travel in %, 2–24."
          mobile="A static image in the same frame. No scroll listeners."
        >
          <Parallax speed={16} className="aspect-[4/3] rounded-xl lg:aspect-[21/9]">
            <SiteImage image={placeholder('factory-floor', 'Placeholder: factory floor')} sizes="92vw" />
          </Parallax>
        </Demo>

        <Demo
          id="image-mask"
          usage={'<ImageMask className="aspect-[4/5]">…image…</ImageMask>'}
          desktop="A cover wipes away (scaleY) while the image settles from 116% to 100% scale."
          mobile="The image is simply there. The cover is transparent unless the engine activates it."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(['gallery-1', 'gallery-2', 'gallery-3'] as const).map((name, i) => (
              <ImageMask key={name} className="aspect-[4/5] rounded-xl" delay={i * 0.12}>
                <div className="relative h-full w-full">
                  <SiteImage
                    image={placeholder(name, `Placeholder: gallery image ${i + 1}`)}
                    sizes="(min-width: 1024px) 30vw, (min-width: 640px) 46vw, 92vw"
                  />
                </div>
              </ImageMask>
            ))}
          </div>
        </Demo>

        <Demo
          id="tilt"
          usage={'<Tilt className="…card…">…</Tilt>'}
          desktop="The card rotates up to 5° towards the pointer and eases back on leave."
          mobile="A normal card. Use a CSS :active press state for touch feedback."
        >
          <div className="grid gap-6 md:grid-cols-3">
            {['T-shirts', 'Hoodies', 'Track suits'].map((name) => (
              <Tilt key={name}>
                <Tile className="min-h-56 font-display text-2xl shadow-soft">{name}</Tile>
              </Tilt>
            ))}
          </div>
        </Demo>

        <Demo
          id="magnetic"
          dark
          usage={'<Magnetic><Button variant="brand">Get a bulk quote</Button></Magnetic>'}
          desktop="The wrapped control follows the pointer by 30% of its offset, then springs back."
          mobile="A plain button with the built-in press state (scale 0.98)."
        >
          <div className="flex flex-wrap items-center gap-8">
            <Magnetic>
              <Button variant="brand" size="xl">
                Get a bulk quote
              </Button>
            </Magnetic>
            <Magnetic>
              <Button variant="outline" size="xl">
                Browse catalog
              </Button>
            </Magnetic>
          </div>
        </Demo>

        <Demo
          id="cursor"
          usage={'<a href="…" data-cursor="View">…</a>'}
          desktop="A brand-coloured disc with the attribute text follows the pointer while it is over any [data-cursor] element."
          mobile="No cursor element is ever created."
        >
          <div className="grid gap-4 md:grid-cols-3">
            {['View', 'Play', 'Drag'].map((label) => (
              <div key={label} data-cursor={label}>
                <Tile className="min-h-48 cursor-pointer">data-cursor=&quot;{label}&quot;</Tile>
              </div>
            ))}
          </div>
        </Demo>

        <Demo
          id="pinned-story"
          dark
          usage={
            '<PinnedStory>\n  <div data-pin-stage>\n    <div data-pin-rail>… data-pin-step ×N … data-pin-progress …</div>\n    <ol><li data-pin-panel>…</li> ×N</ol>\n  </div>\n</PinnedStory>'
          }
          desktop="The stage pins under the header and the panels cross-fade as you scroll (scrubbed), with a step rail and progress bar. Only set up while the section is still below the fold, so there is no layout jump."
          mobile="The same panels stacked as an ordinary list. Nothing is hidden."
          bleed={
            <PinnedStory>
              <div data-pin-stage className="container">
                <div
                  data-pin-rail
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-6 z-10 mx-auto max-w-[1440px] flex-col gap-3 px-10"
                >
                  <div className="flex justify-between gap-2 text-xs font-medium text-muted-foreground">
                    {STORY.map(([title], i) => (
                      <span
                        key={title}
                        data-pin-step
                        className="transition-colors duration-300 data-[active]:text-foreground"
                      >
                        {String(i + 1).padStart(2, '0')} {title}
                      </span>
                    ))}
                  </div>
                  <div className="h-px w-full bg-border">
                    <div data-pin-progress className="h-px w-full origin-left bg-brand" />
                  </div>
                </div>
                <ol className="divide-y divide-border lg:divide-y-0">
                  {STORY.map(([title, image], i) => (
                    <li
                      key={title}
                      data-pin-panel
                      className="grid items-center gap-6 py-6 lg:grid-cols-2 lg:gap-16 lg:py-10"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-ink-800 lg:max-h-[60vh]">
                        <SiteImage
                          image={placeholder(image, `Placeholder: ${title}`)}
                          sizes="(min-width: 1024px) 44vw, 92vw"
                        />
                      </div>
                      <div>
                        <p className="font-mono text-xs text-muted-foreground">
                          {String(i + 1).padStart(2, '0')} / {String(STORY.length).padStart(2, '0')}
                        </p>
                        <h3 className="mt-3 text-display-md">{title}</h3>
                        <p className="mt-4 max-w-md text-lg leading-relaxed text-muted-foreground">
                          Demo panel. On real pages this is the process-timeline block.
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </PinnedStory>
          }
        />

        <Demo
          id="horizontal-scroll"
          usage={
            '<HorizontalScroll label="Products">\n  <div role="listitem">…</div> ×N\n</HorizontalScroll>'
          }
          desktop="The section pins and the track moves sideways as you scroll down, for exactly the overflow distance."
          mobile="A swipeable CSS scroll-snap rail. This is also the no-JavaScript default."
          bleed={
            <HorizontalScroll label="Demo cards">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} role="listitem" className="w-[70vw] sm:w-[40vw] lg:w-[24rem]">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-paper-300">
                    <SiteImage
                      image={placeholder(`product-${(i % 6) + 1}`, `Placeholder: product ${i + 1}`)}
                      sizes="(min-width: 1024px) 24rem, (min-width: 640px) 40vw, 70vw"
                    />
                  </div>
                  <p className="mt-3 font-mono text-xs text-muted-foreground">Card {i + 1} / 8</p>
                </div>
              ))}
            </HorizontalScroll>
          }
        />

        <Demo
          id="hero-fabric"
          dark
          usage={'<HeroFabric className="absolute inset-0" />  // on top of the poster image'}
          desktop="A React Three Fiber cloth shader, imported after idle, fades in over the poster and pauses when off-screen or the tab is hidden."
          mobile="three.js is never requested. The server-rendered poster image is the LCP element and the permanent fallback."
        >
          <div className="relative h-[24rem] overflow-hidden rounded-xl bg-ink-950 lg:h-[32rem]">
            <SiteImage
              image={placeholder('factory-hero', 'Placeholder: hero poster')}
              sizes="92vw"
              className="opacity-40"
            />
            <HeroFabric className="pointer-events-none absolute inset-0" />
            <p className="absolute bottom-6 left-6 font-mono text-xs text-paper/80">
              poster image (always) + fabric canvas (desktop only)
            </p>
          </div>
        </Demo>

        <section className="container py-section text-sm leading-relaxed text-muted-foreground">
          <p className="max-w-2xl">
            Rules every primitive follows: content is visible without JavaScript; only{' '}
            <code className="font-mono">transform</code> and <code className="font-mono">opacity</code>{' '}
            animate; every primitive accepts <code className="font-mono">disabled</code>; anything that is or
            contains the LCP element takes <code className="font-mono">lcp</code>; all ScrollTriggers are
            reverted on route change. See <code className="font-mono">components/motion/README.md</code>.
          </p>
        </section>
      </main>

      <MotionRuntime />
    </>
  );
}
