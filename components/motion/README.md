# Motion layer

**Rule of thumb: desktop gets the show, mobile gets speed.**

| Device                                                            | What runs                                                                                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Phone / tablet / touch / `prefers-reduced-motion`                 | **Zero animation JavaScript.** Optional CSS-only entry fade (`animation-timeline: view()`), CSS scroll-snap carousels, CSS press states. |
| Desktop (≥ 1024px **and** fine pointer **and** no reduced-motion) | `MotionRuntime` dynamically imports `engine.ts` (GSAP + ScrollTrigger + Lenis) **after idle** and enhances `[data-motion]` elements.     |

## Files

- `use-desktop-motion.ts` – `useIsDesktopMotion()` + `whenIdle()`; the single media query that gates everything.
- `DesktopOnly.tsx` – `desktopOnly(() => import('./Heavy'))` and `<DesktopOnly>`; the chunk is requested only on qualifying desktops.
- `MotionRuntime.tsx` – tiny client component in the public layout that boots the engine.
- `engine.ts` – the only file that imports GSAP / Lenis (ESLint `no-restricted-imports` blocks them elsewhere).
- `primitives.tsx` – **server components** that render plain visible HTML + `data-motion` attributes:
  `Reveal`, `Stagger`, `SplitText`, `CountUp`, `Marquee`, `Parallax`, `ImageMask`, `Tilt`, `Magnetic`, `PinnedStory`, `HorizontalScroll`.
- `three/FabricCanvas.tsx` + `HeroFabric.tsx` – optional React Three Fiber hero effect, lazy + desktop only.

## Guarantees

1. Content is visible without JavaScript. The engine only hides an element if it is **below the fold** when the engine starts, so the hero / LCP element is never hidden or delayed.
2. Only `transform` and `opacity` are animated.
3. All ScrollTriggers live in one `gsap.context()` that is reverted on route change and unmount.
4. Text stays in the DOM (SplitText splits into word spans separated by real spaces).
5. Every primitive takes `disabled`; mark LCP content with `lcp`.

See `/dev/motion` for a live demo of every primitive and `npm run perf:mobile-bundle` for the check that
proves GSAP / Lenis / three are absent from the initial (mobile) JavaScript.
