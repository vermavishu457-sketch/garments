#!/usr/bin/env node
/**
 * npm run perf:mobile-bundle        (run after `npm run build`)
 *
 * Proves the "zero animation JavaScript on mobile" rule from the build output:
 *
 *   1. Every prerendered page under .next/server/app (home en + hi, category, product,
 *      /bulk-order, /how-to-order and any other .html that exists) is scanned for the
 *      JavaScript it references: <script src>, <link rel="modulepreload">,
 *      <link rel="preload" as="script"> and chunk paths inside the inlined RSC payload.
 *      That set is what EVERY visitor downloads, phones included.
 *   2. None of those files may contain GSAP, ScrollTrigger, Lenis or three.js.  → FAIL
 *   3. Chunks containing GSAP, ScrollTrigger and Lenis MUST exist elsewhere in
 *      .next/static – i.e. they are separate lazy chunks that only
 *      components/motion/MotionRuntime requests on desktop, after idle.        → FAIL if missing
 *      (three.js is optional: it is only bundled when a hero uses the fabric effect.)
 *
 * Libraries are recognised by fingerprints that survive minification. Before trusting
 * them, the script checks each fingerprint against the installed package, so a library
 * upgrade can never silently turn this check into a no-op.
 *
 * What a static check cannot see is a chunk requested at runtime by mistake; that is
 * covered by tests/e2e/demo/animation-bundle.spec.ts, which inspects real network
 * requests on a phone profile.
 *
 * Options:  --dir <path>   build directory (default .next)
 *           --json         print the JSON report to stdout instead of the table
 * Report:   <dir>/perf/mobile-bundle.json
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** required: a lazy chunk with this library must exist somewhere in the build */
export const SIGNATURES = [
  { lib: 'GSAP', pattern: /\b_gsap\b/, required: true, source: 'node_modules/gsap/gsap-core.js' },
  {
    lib: 'ScrollTrigger',
    pattern: /pin-spacer|gsap-marker-/,
    required: true,
    source: 'node_modules/gsap/ScrollTrigger.js',
  },
  {
    lib: 'Lenis',
    // not plain "lenis": UI components legitimately carry the `data-lenis-prevent` attribute
    pattern: /lenis-(?:smooth|stopped|scrolling)|lenisVersion|lenisStopPropagation/,
    required: true,
    source: 'node_modules/lenis/dist/lenis.mjs',
  },
  {
    lib: 'three.js',
    pattern: /WebGLRenderer/,
    required: false,
    source: 'node_modules/three/build/three.module.js',
  },
];

/** Pages the brief names; the build must have produced at least the two home pages. */
export const KEY_PAGES = [
  { route: '/', file: 'en.html', mustExist: true },
  { route: '/hi', file: 'hi.html', mustExist: true },
  { route: '/products/t-shirts', file: 'en/products/t-shirts.html' },
  {
    route: '/products/t-shirts/classic-crew-neck-t-shirt-180-gsm',
    file: 'en/products/t-shirts/classic-crew-neck-t-shirt-180-gsm.html',
  },
  { route: '/bulk-order', file: 'en/bulk-order.html' },
  { route: '/how-to-order', file: 'en/how-to-order.html' },
];

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, out);
    else if (filter(entry.name)) out.push(full);
  }
  return out;
}

const toPosix = (p) => p.split(sep).join('/');

/** '/_next/static/chunks/a.js?dpl=x' | 'static/chunks/a.js' → 'static/chunks/a.js' (null when not ours) */
function normaliseAssetPath(raw) {
  let value = raw
    .replace(/&amp;/g, '&')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/');
  value = value.split('?')[0].split('#')[0];
  try {
    value = decodeURIComponent(value);
  } catch {
    // keep the raw value – it will simply not be found and is reported as missing
  }
  const index = value.indexOf('static/');
  if (index === -1) return null;
  const path = value.slice(index);
  return path.includes('..') ? null : path;
}

/** Every JS (and CSS) file a prerendered HTML document makes the browser download. */
export function extractAssets(html) {
  const js = new Set();
  const css = new Set();
  const add = (set, raw) => {
    const path = normaliseAssetPath(raw);
    if (path) set.add(path);
  };

  // `<script noModule>` is the legacy-browser polyfill bundle: modern browsers (every phone we
  // target) never download it, so it does not count towards the initial JavaScript.
  const legacy = new Set();
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (/\bnomodule\b/i.test(match[0])) {
      const path = normaliseAssetPath(match[1]);
      if (path) legacy.add(path);
    } else {
      add(js, match[1]);
    }
  }
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag[0])?.[1];
    if (!href) continue;
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag[0])?.[1]?.toLowerCase() ?? '';
    const as = /\bas\s*=\s*["']([^"']+)["']/i.exec(tag[0])?.[1]?.toLowerCase() ?? '';
    if (rel === 'modulepreload' || (rel === 'preload' && as === 'script')) add(js, href);
    if (rel === 'stylesheet' || (rel === 'preload' && as === 'style')) add(css, href);
  }
  // Client-component chunks listed in the inlined RSC payload are fetched during hydration.
  for (const match of html.matchAll(/(?:\/_next\/)?static\/(?:chunks|[A-Za-z0-9_-]+)\/[^"'\\\s<>?]+?\.js/g))
    add(js, match[0]);
  for (const path of legacy) js.delete(path);
  return { js: [...js].sort(), css: [...css].sort() };
}

function gzipSize(buffer) {
  return gzipSync(buffer, { level: 9 }).length;
}

function routeOf(htmlRelative) {
  const path = htmlRelative.replace(/\.html$/, '');
  if (path === 'en') return '/';
  if (path.startsWith('en/')) return `/${path.slice(3)}`;
  return `/${path}`;
}

/**
 * Analyse a Next.js build directory. Pure with respect to the process (no exit, no
 * console) so scripts/check-bundle-budget.mjs can reuse the result.
 */
export function analyseBuild(distDir = '.next') {
  const appDir = join(distDir, 'server', 'app');
  const staticDir = join(distDir, 'static');
  const problems = [];
  const warnings = [];

  if (!existsSync(appDir) || !existsSync(staticDir)) {
    problems.push(`No build output in "${distDir}". Run \`npm run build\` first.`);
    return { distDir, pages: [], lazy: [], files: {}, problems, warnings };
  }

  const fileCache = new Map();
  const inspect = (assetPath) => {
    if (fileCache.has(assetPath)) return fileCache.get(assetPath);
    const full = join(distDir, assetPath);
    let info = null;
    if (existsSync(full) && statSync(full).isFile()) {
      const buffer = readFileSync(full);
      const text = buffer.toString('utf8');
      info = {
        bytes: buffer.length,
        gzip: gzipSize(buffer),
        libs: SIGNATURES.filter((s) => s.pattern.test(text)).map((s) => s.lib),
      };
    }
    fileCache.set(assetPath, info);
    return info;
  };

  const htmlFiles = walk(appDir, (name) => name.endsWith('.html'))
    .map((full) => toPosix(relative(appDir, full)))
    .sort();
  for (const key of KEY_PAGES) {
    if (htmlFiles.includes(key.file)) continue;
    const message = `${key.route} was not prerendered (expected ${toPosix(join(appDir, key.file))})`;
    if (key.mustExist) problems.push(`${message}. The home page must be static.`);
    else
      warnings.push(
        `${message} – it is rendered on demand, so it is covered by the Playwright network test only.`,
      );
  }

  const pages = htmlFiles.map((file) => {
    const html = readFileSync(join(appDir, file), 'utf8');
    const assets = extractAssets(html);
    const scripts = assets.js.map((path) => ({
      path,
      ...(inspect(path) ?? { missing: true, bytes: 0, gzip: 0, libs: [] }),
    }));
    const styles = assets.css.map((path) => ({
      path,
      ...(inspect(path) ?? { missing: true, bytes: 0, gzip: 0, libs: [] }),
    }));
    const offenders = scripts.filter((s) => s.libs.length > 0).map((s) => ({ path: s.path, libs: s.libs }));
    const missing = scripts.filter((s) => s.missing).map((s) => s.path);
    return {
      file,
      route: routeOf(file),
      key: KEY_PAGES.some((k) => k.file === file),
      scripts: scripts.map(({ path, bytes, gzip }) => ({ path, bytes, gzip })),
      jsBytes: scripts.reduce((n, s) => n + s.bytes, 0),
      jsGzip: scripts.reduce((n, s) => n + s.gzip, 0),
      cssGzip: styles.reduce((n, s) => n + s.gzip, 0),
      offenders,
      missing,
    };
  });

  for (const page of pages) {
    for (const offender of page.offenders) {
      problems.push(
        `${page.route} loads ${offender.libs.join(' + ')} in its initial JavaScript (${offender.path})`,
      );
    }
    if (page.scripts.length === 0) {
      warnings.push(`${page.route}: no JavaScript references found in ${page.file} – is the HTML complete?`);
    }
    if (page.missing.length) {
      warnings.push(
        `${page.route}: ${page.missing.length} referenced file(s) not found on disk, e.g. ${page.missing[0]}`,
      );
    }
  }

  // Which chunks carry the animation libraries, and are they all outside the initial set?
  const initial = new Set(pages.flatMap((p) => p.scripts.map((s) => s.path)));
  const allJs = walk(staticDir, (name) => name.endsWith('.js')).map((full) =>
    toPosix(relative(distDir, full)),
  );
  const lazy = SIGNATURES.map((signature) => {
    const chunks = allJs.filter((path) => inspect(path)?.libs.includes(signature.lib));
    return {
      lib: signature.lib,
      required: signature.required,
      chunks: chunks.map((path) => ({ path, gzip: inspect(path).gzip, initial: initial.has(path) })),
    };
  });
  for (const entry of lazy) {
    if (entry.chunks.length > 0) continue;
    if (entry.required) {
      problems.push(
        `No chunk containing ${entry.lib} exists in ${toPosix(staticDir)}. Either the desktop animation engine is no longer ` +
          `bundled, or the fingerprint in scripts/check-mobile-bundle.mjs no longer matches – the check would be meaningless.`,
      );
    } else {
      warnings.push(`${entry.lib} is not bundled at all (optional desktop effect not in use).`);
    }
  }

  return { distDir, pages, lazy, totalJsFiles: allJs.length, problems, warnings };
}

/** The fingerprints must match the installed libraries, otherwise "no match" proves nothing. */
export function verifySignatures(root = process.cwd()) {
  const problems = [];
  for (const signature of SIGNATURES) {
    const file = join(root, signature.source);
    if (!existsSync(file)) {
      if (signature.required)
        problems.push(
          `Cannot verify the ${signature.lib} fingerprint: ${signature.source} is missing (run npm ci).`,
        );
      continue;
    }
    if (!signature.pattern.test(readFileSync(file, 'utf8'))) {
      problems.push(
        `The ${signature.lib} fingerprint ${signature.pattern} no longer matches ${signature.source}. ` +
          `Update SIGNATURES in scripts/check-mobile-bundle.mjs for the new library version.`,
      );
    }
  }
  return problems;
}

export const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

export function parseArgs(argv) {
  const options = { dir: process.env.NEXT_DIST_DIR || '.next', json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') options.dir = argv[++i] ?? options.dir;
    else if (argv[i].startsWith('--dir=')) options.dir = argv[i].slice(6);
    else if (argv[i] === '--json') options.json = true;
  }
  return options;
}

export function writeReport(distDir, name, data) {
  const dir = join(distDir, 'perf');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return toPosix(file);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const signatureProblems = verifySignatures();
  const result = analyseBuild(options.dir);
  const problems = [...signatureProblems, ...result.problems];
  const report = {
    generatedAt: new Date().toISOString(),
    ok: problems.length === 0,
    signatures: SIGNATURES.map((s) => ({ lib: s.lib, pattern: String(s.pattern), required: s.required })),
    pages: result.pages.map(({ scripts, ...page }) => ({ ...page, scriptCount: scripts.length, scripts })),
    lazy: result.lazy,
    problems,
    warnings: result.warnings,
  };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Mobile bundle check – animation libraries must not be in any page’s initial JavaScript\n');
    if (result.pages.length) {
      const width = Math.min(64, Math.max(...result.pages.map((p) => p.route.length)));
      console.log(
        `  ${'page'.padEnd(width)}  ${'JS files'.padStart(8)}  ${'JS gzip'.padStart(10)}  animation libs in initial JS`,
      );
      for (const page of result.pages) {
        const verdict = page.offenders.length
          ? `✗ ${[...new Set(page.offenders.flatMap((o) => o.libs))].join(', ')}`
          : '✓ none';
        const route = page.route.length > width ? `${page.route.slice(0, width - 1)}…` : page.route;
        console.log(
          `  ${route.padEnd(width)}  ${String(page.scripts.length).padStart(8)}  ${kb(page.jsGzip).padStart(10)}  ${verdict}${page.key ? '' : '  (extra page)'}`,
        );
      }
      console.log('\n  Lazy (desktop-only) chunks:');
      for (const entry of result.lazy) {
        if (entry.chunks.length === 0) {
          console.log(
            `    ${entry.lib.padEnd(14)} ${entry.required ? '✗ not found' : '– not bundled (optional)'}`,
          );
          continue;
        }
        for (const chunk of entry.chunks) {
          console.log(
            `    ${entry.lib.padEnd(14)} ${chunk.initial ? '✗ INITIAL' : '✓ lazy   '}  ${kb(chunk.gzip).padStart(9)} gzip  ${chunk.path}`,
          );
        }
      }
    }
    for (const warning of result.warnings) console.log(`\n  ! ${warning}`);
  }

  if (existsSync(options.dir)) {
    const file = writeReport(options.dir, 'mobile-bundle.json', report);
    if (!options.json) console.log(`\n  Report: ${file}`);
  }

  if (problems.length) {
    console.error(`\n✗ Mobile bundle check FAILED:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    console.error(
      '\n  Animation libraries may only be reached through dynamic import() inside components/motion\n' +
        '  (see components/motion/README.md). `npm run analyze` shows which module pulled them in.',
    );
    process.exit(1);
  }
  if (!options.json) {
    console.log(
      `\n✓ ${result.pages.length} prerendered pages checked: no GSAP / ScrollTrigger / Lenis / three.js in initial JavaScript; ` +
        'the animation engine ships as separate lazy chunks.',
    );
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
