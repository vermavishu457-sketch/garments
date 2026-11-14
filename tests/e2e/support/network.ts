import type { Page, Response } from '@playwright/test';

/**
 * Fingerprints of the animation libraries inside MINIFIED bundles (property
 * names and string literals survive minification; variable names do not).
 *
 * Deliberately narrower than the bare words "gsap" / "lenis": the UI kit puts a
 * `data-lenis-prevent` attribute on dialogs and selects (so Lenis leaves their
 * scrolling alone on desktop), and that harmless string ships to phones too.
 */
export const ANIMATION_SIGNATURES: ReadonlyArray<{ library: string; pattern: RegExp }> = [
  { library: 'gsap/ScrollTrigger', pattern: /ScrollTrigger/ },
  { library: 'gsap', pattern: /\b_gsap\b|GreenSock|gsap\.(?:registerPlugin|context|ticker)/ },
  { library: 'lenis', pattern: /lenis-(?:smooth|stopped|scrolling)|\bLenis\b/ },
  { library: 'three', pattern: /WebGLRenderer/ },
];

export type ScriptRecord = {
  url: string;
  /** true when the request started after the window `load` event (i.e. it cannot delay first render) */
  afterLoad: boolean;
  libraries: string[];
};

export function animationLibrariesIn(source: string): string[] {
  return ANIMATION_SIGNATURES.filter((s) => s.pattern.test(source)).map((s) => s.library);
}

/**
 * Records every JavaScript response of a page and which animation libraries its
 * body contains. Call BEFORE `page.goto()`, and use one tracker per page load.
 */
export function trackScripts(page: Page): {
  /** resolves once every script seen so far has been inspected */
  settled: () => Promise<ScriptRecord[]>;
  animationScripts: () => Promise<ScriptRecord[]>;
} {
  let loaded = false;
  const startedAfterLoad = new Set<string>();
  const pending: Array<Promise<ScriptRecord | null>> = [];

  // Meant for ONE document load per tracker: `loaded` is not reset on later navigations.
  page.on('load', () => {
    loaded = true;
  });
  page.on('request', (request) => {
    if (loaded) startedAfterLoad.add(request.url());
  });
  page.on('response', (response: Response) => {
    const request = response.request();
    const url = response.url();
    const isScript = request.resourceType() === 'script' || /\.m?js(\?|$)/.test(new URL(url).pathname);
    if (!isScript || !response.ok()) return;
    pending.push(
      response
        .text()
        .then((body) => ({
          url,
          afterLoad: startedAfterLoad.has(url),
          libraries: animationLibrariesIn(body),
        }))
        // the body of a response is gone if the page navigated away meanwhile – nothing to inspect
        .catch(() => null),
    );
  });

  const settled = async (): Promise<ScriptRecord[]> => {
    let seen = -1;
    let records: Array<ScriptRecord | null> = [];
    // new responses may arrive while we await the earlier bodies
    while (seen !== pending.length) {
      seen = pending.length;
      records = await Promise.all(pending);
    }
    return records.filter((record): record is ScriptRecord => record !== null);
  };

  return {
    settled,
    animationScripts: async () => (await settled()).filter((record) => record.libraries.length > 0),
  };
}

/** Scroll through the whole page the way a visitor would, so lazy content gets a chance to load. */
export async function scrollThroughPage(page: Page): Promise<void> {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.max(400, (page.viewportSize()?.height ?? 800) - 100);
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    // one frame so IntersectionObservers / lazy images react before the next jump
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}
