<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Owner's rules (these override the block above)

## 1. Files you must not read without asking

Never read, grep, glob, cat or list these on your own. They are vendor or generated code and only burn tokens:

`node_modules/`, `.next/`, `out/`, `build/`, `coverage/`, `playwright-report/`, `.lighthouseci/`,
`tests/e2e/tally/harness/dist/`, `package-lock.json`, `*.tsbuildinfo`.

- This includes `node_modules/next/dist/docs/` from the block above. Open it only after the owner says yes, and
  only when the change touches a Next.js API you are unsure of (routing, `proxy.ts`, layouts, route handlers,
  caching, `next.config`). Code in `components/tally/`, `lib/tally/` and `tests/` is plain React/TypeScript and
  never needs those docs.
- Subagents and workflow agents cannot ask. Skip the read and say in the report what you needed and why.
- Running tools that use these folders (tsc, vitest, playwright, eslint, prettier, npx) is fine. Reading their
  source is not.
- In `test-results/`, read only a failing test's `error-context.md`. Never open traces, videos or zips.
- `.claude/settings.json` enforces this with "ask" rules and a hook. Do not edit or remove them.

## 2. Saving tokens

- Search first, then read only the lines you need (Grep, then Read with offset/limit). Never read a file over
  about 400 lines in full. Big files: `lib/tally/types.ts`, `lib/tally/sample.ts`, `lib/tally/engine/*` (gst-returns,
  gst-filing, tds, payroll-statutory, inventory-reports), `lib/tally/tallyxml/{masters,vouchers}.ts`,
  `components/tally/screens/vouchers/accounting/{Editor.tsx,logic.ts}`, `screens/utilities/io.ts`,
  `screens/inventory-masters/forms.tsx`, `screens/payroll/masters.tsx`, `types/database.ts` (generated).
- Do not read a file again after editing it, or twice in one task.
- Run the narrowest check that proves the change: one vitest file, one spec with `--grep`, `--reporter=line`.
  Cut long output with `tail -40` or `grep -E "error|fail|✘"`. Never paste whole logs into a reply.
- Take screenshots only of what you changed and look at each one once.
- Final reports: at most 25 lines. List files changed, checks run with pass counts, and what is left. No code dumps.
- For Tally work, do not explore the rest of the repo (shop, checkout, admin, page builder).

## 3. General

- No new npm dependencies. Do not edit `package.json`, lockfiles or `.env*`.
- Do not commit, push, stash or reset unless the owner asks.
- Port 3000 is the owner's live `next dev`. Do not start, stop or load-test it.
- The machine has 8 GB RAM: at most 3 Playwright workers and about 10 agents at once.

# Tally accounts app — `/admin/tally`

A TallyPrime-style accounting app inside the site: the same screens, keyboard shortcuts and reports. Full docs are
in `docs/TALLY.md`. Read only the section you need; §7 lists the known gaps.

**Access.** The page is PUBLIC until the owner says "make it private". The switch is `TALLY_PUBLIC` in
`lib/tally/access.ts`, with a matching exemption in `proxy.ts`. Do not change either. Anonymous visitors get local
mode; cloud mode needs the `accounts` permission. The page shows the site's brand, never Tally's logo.

**Map**

| Path                                                 | What it holds                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/[locale]/(tally)/admin/tally/`                  | The route. Its own route group, so no admin shell.                                                                                                                                                                                                                            |
| `lib/tally/types.ts`                                 | Every record kind (`Kind`, `KINDS`, `KindData`). A new kind must also be added to the migration's kind check, `screens/company/SyncConflicts.tsx` (KIND_LABEL), `screens/utilities/io.ts` (MASTER_ORDER, KIND_LABELS) and `screens/utilities/DataScreens.tsx` (countCompany). |
| `lib/tally/store/`                                   | IndexedDB store (`idb.ts`, `store.ts`), Supabase sync (`sync.ts`, `remote-supabase.ts`), `edit-log.ts`.                                                                                                                                                                       |
| `lib/tally/engine/`                                  | Pure accounting logic: `books.ts` (posting and cache), statements, GST, TDS, payroll, bills, interest, forex, job work, consolidation. `stat-payment.ts` is a shared registry: each tax area registers its provider and never edits another area's code.                      |
| `lib/tally/tallyxml/`                                | Tally XML import and export. A round trip keeps the same format.                                                                                                                                                                                                              |
| `lib/tally/export/`                                  | PDF (pdf-lib standard fonts, so "Rs." instead of ₹), xlsx, zip, table.                                                                                                                                                                                                        |
| `lib/tally/security/`                                | Users, roles, TallyVault (WebCrypto).                                                                                                                                                                                                                                         |
| `components/tally/core/`                             | `app.tsx` (state, Save, notify, `confirm`, `openDialog`), `keys.tsx` (useKeys dispatcher), `screens.ts`.                                                                                                                                                                      |
| `components/tally/ui/`                               | Dialog, Dialogs, ListPopup, Form, MenuPanel, Report: the only popup and list primitives.                                                                                                                                                                                      |
| `components/tally/screens/<area>/index.ts`           | Each area exports `screens` and `gotoEntries`, registered in `screens/registry.ts`.                                                                                                                                                                                           |
| `supabase/migrations/20260101000012_tally_books.sql` | `tally_records` table and the `tally_push` RPC. Uncommitted; the owner applies it to Supabase.                                                                                                                                                                                |

**UI rules**

- Build popups only with `ui/Dialog`, `ui/Dialogs`, `ui/ListPopup`, `app.confirm` and `app.openDialog`. No ad-hoc
  fixed or absolute boxes.
- No popup may end up off-screen, clipped or overlapping. After a UI change, check it at 1366×768, 1920×1080 and
  390×844. Keep `tests/e2e/tally/layout.spec.ts` green once it exists.
- Prettier trap: prettier-plugin-tailwindcss trims spaces inside className template strings, as in
  `` `t-row${on ? ' is-on' : ''}` ``. Keep the space. `tests/unit/tally-classnames.test.ts` guards it.

**Testing**

- E2E harness (esbuild, port 4517, rebuilds on change): check `curl -s localhost:4517/__status` first. Start it
  with `node tests/e2e/tally/harness/serve.mjs` only if that fails.
- One spec:
  `TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts tests/e2e/tally/<name>.spec.ts --reporter=line --workers=2 --output=test-results/tally-<you>`
- Typecheck: `node tests/e2e/tally/harness/tsc-serial.mjs`. It runs one at a time and prints only error lines.
  Do not run a bare `tsc`.
- Unit tests: `npx vitest run tests/unit/tally-<area>.test.ts`.

# Rest of the project

Not documented here yet; it will be added when work on it starts. Until then, `docs/ARCHITECTURE.md` is the
overview.
