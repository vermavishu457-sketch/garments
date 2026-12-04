/**
 * Fast e2e harness for /admin/tally (no `next dev` compile waits).
 *
 *   node tests/e2e/tally/harness/serve.mjs            # http://localhost:4517/admin/tally
 *   TALLY_HARNESS_PORT=4600 node tests/e2e/tally/harness/serve.mjs
 *
 * esbuild bundles ./entry.tsx (TallyApp + the Tally CSS, local mode) and
 * rebuilds within ~1 s whenever a source file changes, so a fix is live on the
 * next page load. GET /__status → {"ok":true,"errors":[],"builtAt":…,"ms":…}
 * (a failed rebuild keeps serving the last good bundle; check this after edits).
 *
 * Run the Playwright specs against it:
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts
 * The real Next page (/admin/tally on the dev/prod server) must still be checked
 * before shipping — the harness skips page.tsx, proxy.ts and the Next CSS pipeline.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const esbuild = await import(pathToFileURL(path.join(repo, 'node_modules/esbuild/lib/main.js')).href);
const outdir = path.join(here, 'dist');
const port = Number(process.env.TALLY_HARNESS_PORT || 4517);

const status = { ok: false, errors: [], builtAt: 0, ms: 0, builds: 0 };
let started = 0;

const ctx = await esbuild.context({
  entryPoints: [path.join(here, 'entry.tsx')],
  bundle: true,
  outdir,
  format: 'esm',
  jsx: 'automatic',
  sourcemap: 'linked',
  tsconfig: path.join(repo, 'tsconfig.json'),
  nodePaths: [path.join(repo, 'node_modules')],
  alias: { 'next/navigation': path.join(here, 'next-navigation-stub.ts') },
  define: { 'process.env.NODE_ENV': '"development"' },
  banner: { js: 'var process = globalThis.process || { env: { NODE_ENV: "development" } };' },
  loader: { '.module.css': 'local-css' },
  logLevel: 'silent',
  plugins: [
    {
      name: 'status',
      setup(build) {
        build.onStart(() => {
          started = Date.now();
        });
        build.onEnd((result) => {
          status.ok = result.errors.length === 0;
          status.errors = result.errors.map((e) =>
            e.location ? `${e.location.file}:${e.location.line}:${e.location.column} ${e.text}` : e.text,
          );
          status.builtAt = Date.now();
          status.ms = status.builtAt - started;
          status.builds += 1;
          console.log(
            status.ok
              ? `[harness] built in ${status.ms} ms`
              : `[harness] BUILD FAILED (serving last good bundle):\n  ${status.errors.join('\n  ')}`,
          );
        });
      },
    },
  ],
});
await ctx.watch();

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Accounts (harness)</title><link rel="stylesheet" href="/dist/entry.css"></head>
<body style="margin:0"><div id="root"></div><script type="module" src="/dist/entry.js"></script></body></html>`;

const types = { '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

const handler = (req, res) => {
  let url;
  try {
    url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    // Malformed escape (e.g. GET /%E0): answer 400 instead of crashing the shared harness.
    res.writeHead(400).end('bad request');
    return;
  }
  if (url === '/__status') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(status));
    return;
  }
  if (url.startsWith('/dist/')) {
    const file = path.join(outdir, url.slice('/dist/'.length));
    if (!file.startsWith(outdir + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': types[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(data);
    });
    return;
  }
  if (url === '/favicon.ico') {
    res.writeHead(204).end();
    return;
  }
  // Every other path (/admin/tally, /en/admin/tally, /) is the app.
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
};

// Loopback only: the bundle and its source maps (app source) must not be served to the LAN.
// `localhost` may resolve to either address, so listen on both (IPv6 is optional).
http
  .createServer(handler)
  .listen(port, '127.0.0.1', () => console.log(`[harness] http://localhost:${port}/admin/tally`));
http
  .createServer(handler)
  .on('error', () => {})
  .listen(port, '::1');
