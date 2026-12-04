/**
 * `tsc --noEmit` for the whole project, but never two at once on this machine
 * (each run takes ~1–1.5 GB): waits for a lock held by another run, then runs.
 *
 *   node tests/e2e/tally/harness/tsc-serial.mjs            # all errors
 *   node tests/e2e/tally/harness/tsc-serial.mjs tally      # only lines mentioning "tally"
 *
 * Exit code is tsc's (0 = no errors at all, even when filtering the output).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const lock = path.join(os.tmpdir(), 'tally-tsc.lock');
const STALE_MS = 10 * 60 * 1000;
const filter = process.argv[2]?.toLowerCase();

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let waited = 0;
for (;;) {
  try {
    fs.mkdirSync(lock);
    break;
  } catch {
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > STALE_MS)
        fs.rmSync(lock, { recursive: true, force: true });
    } catch {
      /* gone meanwhile */
    }
    if (waited % 30_000 === 0) console.error(`[tsc-serial] waiting for another tsc run… (${waited / 1000}s)`);
    sleep(2000);
    waited += 2000;
  }
}

let code = 1;
try {
  const tsc = path.join(repo, 'node_modules', 'typescript', 'bin', 'tsc');
  const r = spawnSync(process.execPath, [tsc, '--noEmit', '-p', 'tsconfig.json'], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  code = r.status ?? 1;
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const lines = out.split(/\r?\n/).filter(Boolean);
  const shown = filter ? lines.filter((l) => l.toLowerCase().includes(filter)) : lines;
  if (shown.length) console.log(shown.join('\n'));
  const errors = lines.filter((l) => /error TS\d+/.test(l)).length;
  console.log(
    `[tsc-serial] ${errors} error line(s) in the project${filter ? `, ${shown.length} shown for "${filter}"` : ''}.`,
  );
} finally {
  fs.rmSync(lock, { recursive: true, force: true });
}
process.exit(code);
