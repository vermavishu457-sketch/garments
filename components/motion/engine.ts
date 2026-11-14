/**
 * Desktop motion engine. THIS FILE IS ONLY EVER LOADED VIA `import('./engine')`
 * from MotionRuntime, on devices matching DESKTOP_MOTION_QUERY, after idle.
 * It is the only place that imports GSAP / ScrollTrigger / Lenis (ESLint enforces it).
 *
 * How it works
 *   Server components render plain, fully visible HTML with `data-motion="…"`
 *   attributes (see ./primitives.tsx). The engine finds those elements and
 *   enhances them. Consequences:
 *     · No JS / mobile / crawlers → complete static content.
 *     · Anything already in the viewport when the engine starts (hero, LCP) is
 *       left untouched: it is never hidden or re-animated.
 *     · Only `transform` and `opacity` are animated.
 *     · Everything is reverted on route change / unmount (gsap.context().revert()),
 *       which kills every ScrollTrigger.
 */

export type MotionEngine = {
  /** Enhance any `[data-motion]` elements that have not been initialised yet. */
  scan: () => void;
  /** Call after a client-side navigation. */
  routeChanged: () => void;
  destroy: () => void;
};

type Speed = 'slow' | 'normal' | 'fast';
const DURATION: Record<Speed, number> = { slow: 1.15, normal: 0.85, fast: 0.55 };

function speedOf(el: HTMLElement): number {
  const speed = el.dataset.motionSpeed as Speed | undefined;
  return DURATION[speed ?? 'normal'] ?? DURATION.normal;
}

/** Delay is clamped (0–0.6 s) so the page builder cannot make content feel slow. */
function delayOf(el: HTMLElement): number {
  const value = Number(el.dataset.motionDelay ?? 0);
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.6) : 0;
}

function inViewport(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.top < window.innerHeight * 0.92 && rect.bottom > 0;
}

function headerHeight(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--header-h');
  const rem = parseFloat(value);
  return Number.isFinite(rem) ? rem * parseFloat(getComputedStyle(document.documentElement).fontSize) : 76;
}

export async function startEngine(): Promise<MotionEngine> {
  const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([
    import('gsap'),
    import('gsap/ScrollTrigger'),
    import('lenis'),
  ]);
  gsap.registerPlugin(ScrollTrigger);

  /* ---- smooth scroll (Lenis) ------------------------------------------------ */
  const lenis = new Lenis({
    lerp: 0.11,
    smoothWheel: true,
    anchors: true,
    autoToggle: true,
    allowNestedScroll: true,
    prevent: (node) => Boolean(node.closest('[data-lenis-prevent], [role="dialog"], [role="listbox"]')),
  });
  lenis.on('scroll', ScrollTrigger.update);
  const tick = (time: number) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  let context = gsap.context(() => {});
  let seen = new WeakSet<Element>();
  let listenerCleanups: Array<() => void> = [];

  const listen = <K extends keyof HTMLElementEventMap>(
    el: HTMLElement | Document,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
  ) => {
    el.addEventListener(type, handler as EventListener, { passive: true });
    listenerCleanups.push(() => el.removeEventListener(type, handler as EventListener));
  };

  /* ---- per-type initialisers -------------------------------------------------- */

  function fadeUp(el: HTMLElement) {
    if (inViewport(el)) return;
    gsap.set(el, { opacity: 0, y: 36 });
    ScrollTrigger.create({
      trigger: el,
      start: 'top 90%',
      once: true,
      onEnter: () =>
        gsap.to(el, {
          opacity: 1,
          y: 0,
          duration: speedOf(el),
          delay: delayOf(el),
          ease: 'power3.out',
          clearProps: 'opacity,transform',
        }),
    });
  }

  function stagger(el: HTMLElement) {
    if (inViewport(el)) return;
    const marked = el.querySelectorAll<HTMLElement>('[data-motion-item]');
    const items = marked.length ? Array.from(marked) : (Array.from(el.children) as HTMLElement[]);
    if (items.length === 0) return;
    gsap.set(items, { opacity: 0, y: 28 });
    ScrollTrigger.create({
      trigger: el,
      start: 'top 88%',
      once: true,
      onEnter: () =>
        gsap.to(items, {
          opacity: 1,
          y: 0,
          duration: speedOf(el),
          delay: delayOf(el),
          stagger: Math.min(0.08, 0.6 / items.length),
          ease: 'power3.out',
          clearProps: 'opacity,transform',
        }),
    });
  }

  function splitText(el: HTMLElement) {
    if (inViewport(el)) return;
    const words = el.querySelectorAll<HTMLElement>('.split-word > span');
    if (words.length === 0) return;
    gsap.set(words, { yPercent: 115 });
    ScrollTrigger.create({
      trigger: el,
      start: 'top 90%',
      once: true,
      onEnter: () =>
        gsap.to(words, {
          yPercent: 0,
          duration: speedOf(el) + 0.1,
          delay: delayOf(el),
          stagger: Math.min(0.045, 0.7 / words.length),
          ease: 'power4.out',
          clearProps: 'transform',
        }),
    });
  }

  function counter(el: HTMLElement) {
    const target = Number(el.dataset.value);
    if (!Number.isFinite(target) || inViewport(el)) return;
    const finalText = el.textContent ?? '';
    const decimals = Number(el.dataset.decimals ?? 0);
    const format = new Intl.NumberFormat(el.dataset.locale ?? 'en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    // reserve the final width so the changing digits never shift layout
    el.style.minWidth = `${Math.ceil(el.getBoundingClientRect().width)}px`;
    const state = { value: 0 };
    el.textContent = format.format(0);
    listenerCleanups.push(() => {
      el.textContent = finalText;
      el.style.minWidth = '';
    });
    ScrollTrigger.create({
      trigger: el,
      start: 'top 92%',
      once: true,
      onEnter: () =>
        gsap.to(state, {
          value: target,
          duration: 1.6,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = format.format(state.value);
          },
          onComplete: () => {
            el.textContent = finalText;
          },
        }),
    });
  }

  function parallax(el: HTMLElement) {
    const target = el.querySelector<HTMLElement>('[data-parallax-target]') ?? el;
    const amount = Math.min(Math.max(Number(el.dataset.speed ?? 12), 2), 24);
    const rect = el.getBoundingClientRect();
    const nearTop = rect.top + window.scrollY < window.innerHeight * 0.5;
    if (nearTop) {
      // Hero media: starts exactly where it was painted (no jump), drifts as you scroll away.
      gsap.fromTo(
        target,
        { yPercent: 0 },
        {
          yPercent: amount,
          ease: 'none',
          scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true },
        },
      );
      return;
    }
    gsap.fromTo(
      target,
      { yPercent: -amount / 2 },
      {
        yPercent: amount / 2,
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true },
      },
    );
  }

  function maskReveal(el: HTMLElement) {
    if (inViewport(el)) return;
    const cover = el.querySelector<HTMLElement>('[data-mask-cover]');
    const media = el.querySelector<HTMLElement>('[data-mask-media]');
    if (!cover) return;
    gsap.set(cover, { opacity: 1, scaleY: 1, transformOrigin: '50% 0%' });
    if (media) gsap.set(media, { scale: 1.16 });
    ScrollTrigger.create({
      trigger: el,
      start: 'top 82%',
      once: true,
      onEnter: () => {
        gsap.to(cover, { scaleY: 0, duration: speedOf(el) + 0.25, delay: delayOf(el), ease: 'power4.inOut' });
        if (media) {
          gsap.to(media, {
            scale: 1,
            duration: speedOf(el) + 0.6,
            delay: delayOf(el),
            ease: 'power3.out',
            clearProps: 'transform',
          });
        }
      },
    });
  }

  function pinnedScroll(el: HTMLElement) {
    const stage = el.querySelector<HTMLElement>('[data-pin-stage]');
    const panels = Array.from(el.querySelectorAll<HTMLElement>('[data-pin-panel]'));
    // If the visitor has already reached the section, leave the stacked layout (no layout jump).
    if (!stage || panels.length < 2 || el.getBoundingClientRect().top < window.innerHeight) return;
    const steps = Array.from(el.querySelectorAll<HTMLElement>('[data-pin-step]'));
    const bar = el.querySelector<HTMLElement>('[data-pin-progress]');

    el.classList.add('is-pinned');
    listenerCleanups.push(() => {
      el.classList.remove('is-pinned');
      steps.forEach((s) => s.removeAttribute('data-active'));
    });
    gsap.set(panels.slice(1), { opacity: 0, y: 48 });
    const setActive = (index: number) =>
      steps.forEach((s, i) =>
        i === index ? s.setAttribute('data-active', '') : s.removeAttribute('data-active'),
      );
    setActive(0);

    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: stage,
        start: () => `top top+=${headerHeight()}`,
        end: () => `+=${(panels.length - 1) * window.innerHeight * 0.75}`,
        pin: true,
        scrub: 0.6,
        invalidateOnRefresh: true,
        onUpdate: (self) => setActive(Math.round(self.progress * (panels.length - 1))),
      },
    });
    panels.forEach((panel, i) => {
      if (i === 0) return;
      timeline
        .to(panels[i - 1]!, { opacity: 0, y: -48, duration: 1, ease: 'power2.inOut' }, i - 1)
        .to(panel, { opacity: 1, y: 0, duration: 1, ease: 'power2.inOut' }, i - 1);
    });
    if (bar) {
      timeline.fromTo(
        bar,
        { scaleX: 1 / panels.length },
        { scaleX: 1, ease: 'none', duration: panels.length - 1 },
        0,
      );
    }
  }

  function horizontalScroll(el: HTMLElement) {
    const track = el.querySelector<HTMLElement>('[data-hs-track]');
    if (!track || el.getBoundingClientRect().top < window.innerHeight) return;
    el.classList.add('is-horizontal');
    listenerCleanups.push(() => el.classList.remove('is-horizontal'));
    const distance = () => Math.max(0, track.scrollWidth - el.clientWidth);
    if (distance() < 80) {
      el.classList.remove('is-horizontal');
      return;
    }
    gsap.to(track, {
      x: () => -distance(),
      ease: 'none',
      scrollTrigger: {
        trigger: el,
        start: () => `top top+=${headerHeight()}`,
        end: () => `+=${distance()}`,
        pin: true,
        scrub: 0.5,
        invalidateOnRefresh: true,
      },
    });
  }

  function tilt(el: HTMLElement) {
    const max = 5;
    gsap.set(el, { transformPerspective: 900, transformStyle: 'preserve-3d' });
    const rotateY = gsap.quickTo(el, 'rotationY', { duration: 0.5, ease: 'power3.out' });
    const rotateX = gsap.quickTo(el, 'rotationX', { duration: 0.5, ease: 'power3.out' });
    listen(el, 'pointermove', (event) => {
      const rect = el.getBoundingClientRect();
      rotateY(((event.clientX - rect.left) / rect.width - 0.5) * max * 2);
      rotateX(-((event.clientY - rect.top) / rect.height - 0.5) * max * 2);
    });
    listen(el, 'pointerleave', () => {
      rotateY(0);
      rotateX(0);
    });
  }

  function magnetic(el: HTMLElement) {
    const strength = 0.3;
    const moveX = gsap.quickTo(el, 'x', { duration: 0.45, ease: 'power3.out' });
    const moveY = gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power3.out' });
    listen(el, 'pointermove', (event) => {
      const rect = el.getBoundingClientRect();
      moveX((event.clientX - (rect.left + rect.width / 2)) * strength);
      moveY((event.clientY - (rect.top + rect.height / 2)) * strength);
    });
    listen(el, 'pointerleave', () => {
      moveX(0);
      moveY(0);
    });
  }

  const INITIALISERS: Record<string, (el: HTMLElement) => void> = {
    'fade-up': fadeUp,
    stagger,
    split: splitText,
    counter,
    parallax,
    'mask-reveal': maskReveal,
    'pinned-scroll': pinnedScroll,
    'horizontal-scroll': horizontalScroll,
    tilt,
    magnetic,
    // 'marquee' is pure CSS on every device.
  };

  /* ---- custom cursor on [data-cursor] hover targets ----------------------------- */
  const cursor = document.createElement('div');
  cursor.className = 'site-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cursor);
  const cursorX = gsap.quickTo(cursor, 'x', { duration: 0.35, ease: 'power3.out' });
  const cursorY = gsap.quickTo(cursor, 'y', { duration: 0.35, ease: 'power3.out' });
  let cursorTarget: Element | null = null;
  const onPointerMove = (event: PointerEvent) => {
    cursorX(event.clientX);
    cursorY(event.clientY);
    const target = (event.target as Element | null)?.closest?.('[data-cursor]') ?? null;
    if (target === cursorTarget) return;
    cursorTarget = target;
    if (target) {
      cursor.textContent = target.getAttribute('data-cursor') || '';
      gsap.to(cursor, { opacity: 1, scale: 1, duration: 0.3, ease: 'power3.out', overwrite: 'auto' });
    } else {
      gsap.to(cursor, { opacity: 0, scale: 0.2, duration: 0.25, ease: 'power3.in', overwrite: 'auto' });
    }
  };
  document.addEventListener('pointermove', onPointerMove, { passive: true });

  /* ---- scan / reset ------------------------------------------------------------- */
  function scan() {
    const elements = document.querySelectorAll<HTMLElement>('[data-motion]');
    let added = false;
    context.add(() => {
      elements.forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const type = el.dataset.motion;
        const init = type ? INITIALISERS[type] : undefined;
        if (init) {
          init(el);
          added = true;
        }
      });
    });
    if (added) ScrollTrigger.refresh();
  }

  function reset() {
    listenerCleanups.forEach((cleanup) => cleanup());
    listenerCleanups = [];
    context.revert(); // kills every tween + ScrollTrigger created in the context and restores inline styles
    context = gsap.context(() => {});
    seen = new WeakSet();
  }

  // Content that streams in later (Suspense) or is added by client components.
  let scanTimer: number | undefined;
  const observer = new MutationObserver(() => {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(scan, 250);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Fonts / images can change layout after ScrollTrigger measured it.
  const onLoad = () => ScrollTrigger.refresh();
  window.addEventListener('load', onLoad);
  void document.fonts?.ready.then(() => ScrollTrigger.refresh());

  return {
    scan,
    routeChanged() {
      reset();
      // A link such as /bulk-order#quote must land on its target, not at the top.
      const hashTarget = () => {
        const id = decodeURIComponent(window.location.hash.slice(1));
        return id ? document.getElementById(id) : null;
      };
      if (!hashTarget()) lenis.scrollTo(0, { immediate: true, force: true });
      const main = document.getElementById('main');
      // Page transition (< 300 ms). Only on client-side navigations, never on first load.
      if (main) {
        gsap.fromTo(
          main,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'opacity,transform' },
        );
      }
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          scan();
          // after the scan, because pinned sections above the target change the page height
          const target = hashTarget();
          if (target) lenis.scrollTo(target, { immediate: true, force: true, offset: -headerHeight() });
        }),
      );
    },
    destroy() {
      observer.disconnect();
      window.clearTimeout(scanTimer);
      window.removeEventListener('load', onLoad);
      document.removeEventListener('pointermove', onPointerMove);
      reset();
      context.revert();
      cursor.remove();
      gsap.ticker.remove(tick);
      lenis.destroy();
    },
  };
}
