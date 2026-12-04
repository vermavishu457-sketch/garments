# Accounts books (`/admin/tally`)

`/admin/tally` is a TallyPrime-style accounting app built into the site: the same Gateway, menus, screens,
labels, colours and keyboard behaviour as TallyPrime 4.x–6.x, with the site's own brand in the top bar. It keeps
the books of one or more companies: masters, accounting and inventory vouchers, GST, the usual reports, payroll,
and Tally XML import/export so books can move between TallyPrime and this app.

It is a full-screen client app. It lives in its own route group, `app/[locale]/(tally)/`, so it does not get the
admin shell layout.

| Where                                       | What                                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/[locale]/(tally)/admin/tally/`         | The page (decides cloud or local mode), layout (CSS) and `ForgetCloudCopy`                                                                                            |
| `components/tally/`                         | The UI. `core/` (key dispatcher, app context, navigation, export contract), `ui/` (forms, list popups, dialogs, reports), `shell/` (window chrome), `screens/<area>/` |
| `lib/tally/types.ts`, `defaults.ts`         | Data model (one record per company, master or voucher), 28 predefined groups, voucher types, states, UQCs                                                             |
| `lib/tally/engine/`                         | Accounting engine: balances, statements, GST, bills, stock, cost centres, interest, payroll, GST returns                                                              |
| `lib/tally/store/`                          | Local store (memory + IndexedDB), cloud sync engine, Supabase remote                                                                                                  |
| `lib/tally/tallyxml/`                       | Tally XML reader/writer                                                                                                                                               |
| `supabase/migrations/…0012_tally_books.sql` | Cloud table `tally_records`, sequence `tally_seq`, RLS policy and `tally_push()`                                                                                      |
| `lib/tally/access.ts`                       | `TALLY_PUBLIC` switch and the IndexedDB namespace rule                                                                                                                |

---

## 1. Access

`lib/tally/access.ts` holds one switch:

```ts
export const TALLY_PUBLIC = true; // PUBLIC FOR NOW
```

**While `TALLY_PUBLIC` is `true`** (the current setting, at the owner's request), the page opens without signing in:

- Anyone who is **not** signed in with the `accounts` permission works in **local mode**. Their books stay in their
  own browser, and nothing is read from or sent to the server.
- **Admins, and staff who have the `accounts` permission** (_Admin → Team & roles → Accounts books (Tally)_), work
  in **cloud mode**.
- The cloud copy is always protected. The database itself (RLS on `tally_records`, and the permission check inside
  `tally_push()`) refuses everyone who lacks `accounts`, whatever the page does.
- `proxy.ts` still refreshes the Supabase session on `/admin/tally`; only the login and role gate is skipped.

**To make it private**, set `TALLY_PUBLIC = false` and deploy. Then:

- `proxy.ts` sends signed-out visitors to `/login?next=/admin/tally`.
- The page calls `requirePermission('accounts')`, so only admins and staff with `accounts` get in, always in cloud mode.
- Nothing else needs to change.

**Demo mode** (no Supabase keys configured) always works in local mode.

### Local books on shared computers

Each browser keeps its books in IndexedDB under `tally-books:<key>`:

| Who                                              | Key                                     |
| ------------------------------------------------ | --------------------------------------- |
| Cloud user                                       | `<user id>` (a cache of the cloud copy) |
| Signed in, but without the `accounts` permission | `local:<user id>`                       |
| Anonymous visitor                                | `local`                                 |

Because of this, one person's local books are never listed for another person.

- **Sign-out** (`POST /auth/signout`) deletes this browser's cached cloud copy (`lib/tally/signout.ts`). If the copy
  still has unsaved rows, the user is asked first.
- **Permission removed:** if a signed-in user loses `accounts`, the page deletes their cached cloud copy the next
  time they open it (`ForgetCloudCopy.tsx`).
- **Anonymous `local` books** are never deleted automatically. They are the only copy of those books.

### Setting up the cloud copy

1. Apply the migration: `supabase db push` (or run `supabase/migrations/20260101000012_tally_books.sql`).
2. Give the `accounts` permission to the staff who keep the books. Admins have it implicitly.

## 2. Local mode and cloud mode

Both modes run the same app on the same local store, so every keystroke and report works against memory or
IndexedDB and feels instant, even with tens of thousands of vouchers.

- **Local mode:**
  - The books live only in this browser's IndexedDB. Other tabs of the same browser see changes live (through
    BroadcastChannel).
  - **Save** (`Ctrl+S`, or the _S: Save_ slot in the bottom bar) marks the changes as saved locally. The counter on
    the slot shows how many records have changed since the last Save.
  - Back up with _Alt+Y → Backup_, which writes a JSON file.
  - _Alt+Y → Synchronisation Status → F8 Import Local Books_ copies local companies into the cloud once you sign in
    with `accounts`. Afterwards it offers to remove them from the local store.
- **Cloud mode:**
  - The same local copy, plus sync with `public.tally_records`.
  - The status bar shows the sync state (_Synced 2 min ago_, _Downloading… n_, _Saving… n_, _Offline_, _Sync error_),
    and the counter on the _S: Save_ slot shows how many records are not yet in the cloud.

## 3. How sync works (cloud mode)

The cloud copy is stored in `public.tally_records`:

- Every company, master and voucher is one row: `(id, company_id, kind, data, deleted, seq)`.
- Every write takes the next value of the global sequence `tally_seq`. Writes are serialised by an advisory lock, so
  `seq` order is commit order.

**Download (pull).** A device remembers the highest `seq` it has seen and asks only for `seq > lastSeq`, 1,000 rows
per page.

- A **new device** (empty IndexedDB) shows a download progress screen and fetches everything once.
- After that, every pull is a **delta**. A device that was away for a month downloads only that month's changes.
- Pulls run when the app opens, on window focus, on reconnect, and every 3 minutes, so other people's saved work
  appears without a reload.

**Upload (Save).** Nothing goes to the cloud until someone presses **Save** (`Ctrl+S`, or _Alt+Z → Send_).

- Save pushes every dirty row through `tally_push()`, in chunks of at most 500 rows and about 4 MB.
- Each row carries the `seq` it was based on (`base_seq`).
- After the push, Save pulls, so the device also gets what others saved in the meantime.
- **Deletes** are tombstones (`deleted = true`, data `{}`), so they sync too, and no personal data stays behind.
- A Save whose answer is lost (network drop) is safe to repeat. The rows are marked "sent" before the push, and on
  the next Save an echo of our own earlier upload is recognised.

**Conflicts.** If someone else saved a row after this device last saw it, the server does not overwrite it. It
returns the row as a **conflict**, and the _Sync Conflicts_ screen opens:

- `M` / `Enter` keeps mine, `T` keeps theirs.
- `Alt+M` / `Alt+T` apply that choice to every conflict.

A push that tries to move a row to another company, or to change its kind, is also answered as a conflict, and
_Keep Theirs_ repairs it.

**Limits.**

- One row may hold at most 512,000 bytes of JSON. Larger rows are reported by name and stay unsaved; the rest of
  the Save still goes through.
- One call may hold at most 1,000 rows and 16 MB.
- `tally_push` has `lock_timeout = 10s`.

**Repair** (_Alt+Y → Repair_) rebuilds the local copy from the cloud. It stops if there are unsaved conflicts.

## 4. Tally XML import and export

TallyPrime exchanges data as **XML (Data Interchange)**, and that is what this app reads and writes
(`lib/tally/tallyxml/`).

- **Import:** _Alt+O → Open Tally File (XML)_, or _Alt+Y → Open Tally File_. Choose the file, check the preview
  (company, counts, warnings), then import it.
  - Import it as a **new company**, or **merge** it into the open company.
  - A merge matches masters by name, and vouchers by `GUID`, or, when a voucher has no GUID, by a fingerprint of
    its date, type, number and amounts. Importing the same file twice adds nothing twice.
  - Vouchers dated before the company's books-beginning date are skipped, with a warning.
- **Export:** _Alt+E → Tally Format (XML)_. Choose masters, transactions or both, all vouchers or only the current
  period, and the encoding (Unicode/UTF-16 or UTF-8). `Ctrl+A` downloads the file, which TallyPrime imports with
  _Import → Masters / Transactions_.
- **Round trip:** a company that came from a Tally file is exported **in the same format** as that file:
  - The same envelope, encoding, BOM and element order.
  - Elements that were not changed are written back byte for byte, including the Tally tags this app does not
    model, which are kept verbatim.
  - Altered records are rewritten. Deleted vouchers are exported with `ACTION="Delete"`.

  `tests/e2e/tally/tally-xml.spec.ts` checks this end to end: import → reports → alter → new invoice → export →
  re-import gives the same Trial Balance, and a UTF-16 file with Unicode names exports back byte for byte.

**Supported.** TallyPrime and Tally.ERP 9 XML exports, and the XML of Tally's HTTP/ODBC integration (an `ENVELOPE`
with `TALLYMESSAGE`s or a `COLLECTION`), in UTF-8 or UTF-16 LE/BE (with BOM sniffing). Covered:

- **Masters:** groups, ledgers (with GST, bank and bill-wise details), voucher types, units, godowns, stock groups,
  categories and items, cost categories and centres, currencies, and payroll masters (employees, employee groups,
  pay heads, attendance types).
- **Vouchers:** all voucher types, with ledger, inventory, bill, batch and cost-centre allocations, GST and
  e-Invoice/e-Way Bill details.

**Not supported.**

- **Tally's binary data and backup files** (`.900`, `.1800`, `.001`, `.tbk`, `.tsf`, the company data folder).
  They use a proprietary format. The app recognises them and explains how to export XML from Tally instead
  (_Export → Masters / Transactions → Format: XML (Data Interchange)_).
- **JSON or Excel exports from Tally** are not read as Tally data. They are separate from this app's own JSON
  backup and its CSV ledger/stock-item import.

**Other formats.**

- `Ctrl+E` on any report exports it as Excel, CSV, JSON or PDF (through print). Text cells are protected against
  spreadsheet formula injection.
- _Alt+Y → Backup/Restore_ uses this app's own JSON format.
- _Alt+O → Bank Statement_ imports a CSV and auto-matches it for bank reconciliation.

## 5. Keyboard

Everything works from the keyboard as in TallyPrime, and everything also works with the mouse: rows and buttons
can be clicked, and dialogs have ✕. All keys go through one dispatcher (`components/tally/core/keys.tsx`).

| Keys                                                         | Action                                                                             |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `Enter` / `Esc`                                              | Accept the field and move on / go back (asks _Quit ?_ when there is unsaved input) |
| `Ctrl+A` / `Ctrl+Q`                                          | Accept the form or voucher / quit the screen                                       |
| `Alt+K` `Alt+Y` `Alt+Z` `Alt+O` `Alt+E` `Alt+M` `Alt+P` `F1` | Company, Data, Exchange, Import, Export, Share, Print, Help menus                  |
| `Alt+G` / `Ctrl+G`                                           | Go To / Switch To                                                                  |
| `F2` / `Alt+F2`                                              | Change date / change period                                                        |
| `F3` / `Alt+F3` / `Ctrl+F3`                                  | Change company / select company / shut company                                     |
| `F11` / `F12`                                                | Company features / configure                                                       |
| `Ctrl+S`                                                     | Save (sync to the cloud in cloud mode)                                             |
| `F4` `F5` `F6` `F7` `F8` `F9`                                | Contra, Payment, Receipt, Journal, Sales, Purchase                                 |
| `Alt+F5` / `Alt+F6`                                          | Debit Note / Credit Note                                                           |
| `Alt+F7` `Alt+F8` `Alt+F9`                                   | Stock Journal, Delivery Note, Receipt Note                                         |
| `Ctrl+F4` `Ctrl+F5` `Ctrl+F6` `Ctrl+F7` `Ctrl+F8` `Ctrl+F9`  | Payroll, Rejection Out, Rejection In, Physical Stock, Sales Order, Purchase Order  |
| `F10`                                                        | Other vouchers / other masters                                                     |
| `Ctrl+H`                                                     | Change mode (item invoice, accounting invoice, as voucher; single or double entry) |
| `Alt+C` / `Ctrl+Enter`                                       | Create a master from a list / alter the master in the field                        |
| `Ctrl+D` / `Ctrl+R` / `Alt+R`                                | Remove a voucher line / repeat the narration (same type / same party)              |
| `Ctrl+I` / `Ctrl+T` / `Ctrl+L`                               | More details / post-dated / optional                                               |
| `Alt+S` / `Alt+A`                                            | Stock Query / GST tax analysis (in a voucher)                                      |
| `Alt+2` / `Alt+I` / `Alt+D` / `Alt+X`                        | Duplicate / insert / delete / cancel voucher                                       |
| `PgUp` / `PgDn`                                              | Previous / next voucher or master                                                  |
| `Alt+F1` / `Alt+F5`                                          | Detailed / condensed report                                                        |
| `Ctrl+B`, `Ctrl+J`, `Ctrl+F` / `Alt+F12`                     | Basis of values, exception reports, filter                                         |
| `Ctrl+E` / `Ctrl+M` / `Ctrl+Alt+W` / `Ctrl+P`                | Export / e-mail / WhatsApp / print the current report or voucher                   |

`Ctrl+F1` (or _F1 → Keyboard Shortcuts_) shows the full list inside the app.

## 6. Tests

| Layer                              | Command                                                                                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (engine, XML, sync, UI logic) | `npx vitest run tests/unit/tally-*.test.ts` (25 files, including 20,000-voucher performance checks)                                                   |
| RLS / database functions           | `npx vitest run tests/rls/tally.test.ts tests/rls/tally-security.test.ts` (PGlite, no Docker)                                                         |
| Browser, fast harness              | `TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts --workers=3 --output=test-results/tally-<name>`                                    |
| Browser, the real Next page        | `npx playwright test -c playwright.tally.config.ts chrome company --workers=1` (against `next dev`/`next start` on :3000; `TALLY_BASE_URL` overrides) |

**The harness** (`tests/e2e/tally/harness/serve.mjs`) bundles the same `TallyApp` and CSS with esbuild, in local
mode, on `http://localhost:4517/admin/tally`.

- It rebuilds within a second of a file change, and `GET /__status` reports build errors.
- The Playwright config starts it automatically when `TALLY_HARNESS=1` is set.
- It skips `page.tsx`, `proxy.ts` and the Next CSS pipeline, so run the real page once before shipping.
- It listens on loopback only.

**The specs** use Microsoft Edge (`channel: 'msedge'`, nothing to download) and a fresh browser context per test,
so IndexedDB starts empty.

- `tests/e2e/tally/support.ts` has the helpers.
- Pages expose `window.__tally` (store, sync, sample data, engine, navigation) in non-production builds.
- Pass your own `--output` folder when several runs share a machine.
- `smoke.spec.ts` is the quickest end-to-end check. It covers company → ledgers → GST invoice → receipt → reports
  → Save → reload, and opens every Go To entry (basic and advanced) with every feature on, checking for crashes.

**Type-check and lint:** `npx tsc --noEmit -p tsconfig.json` and
`npx eslint components/tally lib/tally "app/[locale]/(tally)" tests/e2e/tally`.

> **Prettier note.** The repo's Prettier config uses `prettier-plugin-tailwindcss`. That plugin trims the spaces
> at the ends of string literals inside ``className={`…`}`` expressions. Always put the space between class names in
> the template text (`` `t-row ${on ? 'is-on' : ''}` ``), never inside the string (`` `t-row${on ? ' is-on' : ''}` ``).
> Otherwise a `prettier --write` (also run by lint-staged on commit) glues the classes together.

## 7. Known gaps compared with TallyPrime

**Not built**

- **Statutory modules:**
  - TDS/TCS returns and challans.
  - Statutory payroll: automatic PF, ESI, PT and income-tax rules, and challans. PF-style heads can still be set up
    as ordinary computed pay heads.
  - GST portal JSON for filing GSTR-1 and GSTR-3B. The reports exist; GSTR-2A/2B JSON import and e-Way Bill /
    e-Invoice JSON export are built.
- **Company tools:** TallyVault, users and passwords / security control, Edit Log (`Alt+Q`), group companies,
  split company, multi-currency revaluation, and job-work and POS invoicing.
- **Shortcuts:**
  - `Ctrl+N` / `Alt+C` calculator.
  - `Ctrl+K` / `Ctrl+W` language.
  - `Ctrl+Alt+N/R/B/T`.
  - `Alt+4` (₹ symbol).
  - `Alt+J` (stat adjustment).
  - `Ctrl+O` (related reports).
  - `Alt+V` (manufacturing journal from quantity).
  - `Ctrl+Alt+U` (voucher number details).
  - `Alt+L` (fetch GSTIN details).
- **Tally's binary data and backup files:** use XML (see §4).

**Behaves differently**

- **Reports:**
  - `Ctrl+B` and Space line selection work only in the Day Book and Stock Summary, not in the Trial Balance,
    Balance Sheet or P&L.
  - The Day Book's detailed view has no blank line between vouchers.
- **Entry:**
  - In a plain text field with typed text, `Esc` asks _Quit ?_ instead of first clearing the field.
  - Nature of Group and Type of Unit open in the side list rather than a small popup.
  - Credit and Debit Notes start bill-wise at _New Ref_ (TallyPrime may default to _Agst Ref_).
- **Vouchers:**
  - An accounting invoice works out GST from the sales or purchase ledger's GST rate. If that ledger has none, the
    tax is 0.
  - In the Stock Journal, the Source and Destination panes are stacked rather than side by side.
  - The Journal shows By/To unless _Use Dr/Cr_ is switched on in F12.
  - A Payroll voucher imported from Tally XML has no per-employee breakdown and opens read-only.
- **Bottom bar:** the Gateway and master forms keep this app's bottom bar (Save and sync status).
- **Cloud sync:** two tabs of the same browser pressing Save at the same instant can show a false conflict, which
  _Keep Mine_ resolves. There is no cross-tab lock.
- **Post-dated vouchers** stay out of the books until their date, which is worked out when the books are built.
  They are not converted to regular vouchers in the store.
