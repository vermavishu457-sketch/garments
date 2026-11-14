#!/usr/bin/env node
/**
 * npm run perf:budget        (run after `npm run build`)
 *
 * Performance budget enforced in CI:
 *   · initial JavaScript per prerendered public page, gzip, summed over every file the HTML
 *     references (same analysis as scripts/check-mobile-bundle.mjs)
 *   · no image in /public above the per-file limit (large media belongs in Supabase Storage,
 *     where next/image resizes and converts it to AVIF / WebP)
 *
 * Exits non-zero when a budget is exceeded. Budgets are deliberate: raise one only together
 * with a note in docs/PERFORMANCE.md explaining what the extra bytes buy.
 *
 * Options:  --dir <path>   build directory (default .next)
 * Report:   <dir>/perf/bundle-budget.json
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseBuild, kb, parseArgs, writeReport } from './check-mobile-bundle.mjs';

/* ---- the budget (kB = 1024 bytes) ---------------------------------------------------------- */
export const BUDGET = {
  // gzip size of ALL JavaScript referenced by a page's HTML (framework + shared + page chunks)
  initialJsGzipKb: 190,
  // per-route exceptions, e.g. { "/checkout": 230 } – keep this list short and justified
  initialJsGzipKbByRoute: {
    // noindex utility pages with client-side form validation; not landing pages
    '/forgot-password': 200,
    '/hi/forgot-password': 200,
  },
  // render-blocking CSS per page, gzip
  initialCssGzipKb: 40,
  // largest single image allowed in /public
  publicImageMaxKb: 400,
  // routes that are not part of the public site budget (staff tools, internal demos)
  ignoreRoutes: ['/admin', '/account', '/dev', '/_not-found', '/_global-error'],
};
/* -------------------------------------------------------------------------------------------- */

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.gif',
  '.svg',
  '.ico',
  '.bmp',
  '.tif',
  '.tiff',
]);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** '/hi/products/x' and '/products/x' share one budget entry: the locale prefix is not a different page. */
function budgetRoute(route) {
  const stripped = route.replace(/^\/(?:en|hi)(?=\/|$)/, '');
  return stripped === '' ? '/' : stripped;
}

function isIgnored(route) {
  const base = budgetRoute(route);
  return BUDGET.ignoreRoutes.some((prefix) => base === prefix || base.startsWith(`${prefix}/`));
}

export function checkBudget(distDir = '.next', publicDir = 'public') {
  const build = analyseBuild(distDir);
  const failures = [...build.problems.filter((p) => /No build output|was not prerendered/.test(p))];

  const pages = build.pages
    .filter((page) => !isIgnored(page.route))
    .map((page) => {
      const limitKb = BUDGET.initialJsGzipKbByRoute[budgetRoute(page.route)] ?? BUDGET.initialJsGzipKb;
      const jsKb = page.jsGzip / 1024;
      const cssKb = page.cssGzip / 1024;
      return {
        route: page.route,
        key: page.key,
        files: page.scripts.length,
        jsGzip: page.jsGzip,
        jsLimit: limitKb * 1024,
        jsOk: jsKb <= limitKb,
        cssGzip: page.cssGzip,
        cssOk: cssKb <= BUDGET.initialCssGzipKb,
        largest: [...page.scripts].sort((a, b) => b.gzip - a.gzip).slice(0, 5),
      };
    });

  for (const page of pages) {
    if (!page.jsOk) {
      failures.push(
        `${page.route}: initial JS is ${kb(page.jsGzip)} gzip, budget ${kb(page.jsLimit)} (over by ${kb(page.jsGzip - page.jsLimit)})`,
      );
    }
    if (!page.cssOk) {
      failures.push(`${page.route}: CSS is ${kb(page.cssGzip)} gzip, budget ${BUDGET.initialCssGzipKb}.0 kB`);
    }
  }
  if (build.pages.length > 0 && pages.length === 0) failures.push('No public pages were found to measure.');

  const images = walk(publicDir)
    .filter((file) => IMAGE_EXTENSIONS.has(extname(file).toLowerCase()))
    .map((file) => ({ path: relative(process.cwd(), file).split(sep).join('/'), bytes: statSync(file).size }))
    .sort((a, b) => b.bytes - a.bytes);
  const oversized = images.filter((image) => image.bytes > BUDGET.publicImageMaxKb * 1024);
  for (const image of oversized) {
    failures.push(
      `${image.path} is ${kb(image.bytes)}; images in /public must stay under ${BUDGET.publicImageMaxKb} kB`,
    );
  }

  return {
    budget: BUDGET,
    pages,
    images: {
      count: images.length,
      totalBytes: images.reduce((n, i) => n + i.bytes, 0),
      largest: images.slice(0, 5),
      oversized,
    },
    failures,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = checkBudget(options.dir);

  console.log('Performance budget\n');
  if (result.pages.length) {
    const width = Math.min(64, Math.max(...result.pages.map((p) => p.route.length)));
    console.log(
      `  ${'page'.padEnd(width)}  ${'files'.padStart(5)}  ${'JS gzip'.padStart(10)}  ${'budget'.padStart(10)}  ${'used'.padStart(5)}  ${'CSS gzip'.padStart(9)}`,
    );
    for (const page of [...result.pages].sort((a, b) => b.jsGzip - a.jsGzip)) {
      const route = page.route.length > width ? `${page.route.slice(0, width - 1)}…` : page.route;
      const used = `${Math.round((page.jsGzip / page.jsLimit) * 100)}%`;
      console.log(
        `  ${route.padEnd(width)}  ${String(page.files).padStart(5)}  ${kb(page.jsGzip).padStart(10)}  ${kb(page.jsLimit).padStart(10)}  ${used.padStart(5)}  ${kb(page.cssGzip).padStart(9)}  ${page.jsOk && page.cssOk ? '✓' : '✗ OVER BUDGET'}`,
      );
    }
    const heaviest = [...result.pages].sort((a, b) => b.jsGzip - a.jsGzip)[0];
    console.log(`\n  Largest files on ${heaviest.route}:`);
    for (const file of heaviest.largest) console.log(`    ${kb(file.gzip).padStart(9)} gzip  ${file.path}`);
  }

  console.log(
    `\n  Images in /public: ${result.images.count} files, ${kb(result.images.totalBytes)} total, limit ${BUDGET.publicImageMaxKb} kB each` +
      (result.images.largest[0]
        ? ` (largest: ${result.images.largest[0].path}, ${kb(result.images.largest[0].bytes)})`
        : ''),
  );

  if (existsSync(options.dir)) {
    const file = writeReport(options.dir, 'bundle-budget.json', {
      generatedAt: new Date().toISOString(),
      ok: result.failures.length === 0,
      ...result,
    });
    console.log(`  Report: ${file}`);
  }

  if (result.failures.length) {
    console.error(`\n✗ Performance budget exceeded:\n${result.failures.map((f) => `  - ${f}`).join('\n')}`);
    console.error(
      '\n  Find the cause with `npm run analyze`. See docs/PERFORMANCE.md → "When a budget fails".',
    );
    process.exit(1);
  }
  console.log(
    `\n✓ ${result.pages.length} pages within the ${BUDGET.initialJsGzipKb} kB gzip initial-JS budget; no oversized images.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
