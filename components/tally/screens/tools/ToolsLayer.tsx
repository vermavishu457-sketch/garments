'use client';

/**
 * App-wide keys of the "tools" area, mounted once in the Shell (just above the Shell's own
 * global keys, so screens that use a combo themselves still get it first):
 *
 *   Ctrl+N          Calculator pane (also Alt+C in an amount / quantity field)
 *   Ctrl+K / Ctrl+W Display / data-entry language (English; others listed as not available)
 *   Ctrl+Alt+N      Notifications                Ctrl+Alt+R  Rewrite data (rebuild indexes + Books)
 *   Ctrl+Alt+B      Build information            Ctrl+Alt+T  TDL & add-on details
 *   Alt+4 / Ctrl+4  Insert the base currency symbol (₹) in the current field
 *   Ctrl+O          Related reports of the current report / ledger / stock item
 *   Ctrl+Alt+U      Voucher No. details (in voucher entry; Enter uses an unused number)
 *   Alt+L           Validate GSTIN (offline). The ledger form handles it itself to fill State/PAN.
 */
import { useCallback, useRef, useState } from 'react';
import { dropBooks, getBooks, type Books } from '@/lib/tally/engine/books';
import { validateGstin } from '@/lib/tally/gstin';
import { useNav, useStoreVersion, useTally, type TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import type { ScreenEntry } from '../../core/screens';
import { SCREENS } from '../registry';
import { CalculatorPane, type CalcLine } from './Calculator';
import { openLanguage, openRelatedReports, openVoucherNumberDetails, validateGstinDialog } from './dialogs';
import { contextOf, integrityIssues, relatedReports, type RelatedContext } from './logic';
import type { RewriteResult } from './screens';
import './tools.css';

/** Inputs that take typed text (not read-only Yes/No boxes or list pickers). */
function editableInput(el: Element | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (el instanceof HTMLTextAreaElement && !el.readOnly && !el.disabled) return el;
  if (!(el instanceof HTMLInputElement) || el.readOnly || el.disabled) return null;
  if (!['text', 'search', ''].includes(el.type)) return null;
  return el;
}

/** Put text at the caret of an input the way typing would (React sees an input event). */
export function insertAtCaret(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  el.setRangeText(text, start, end, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Set an input's value like a user would, so its React onChange runs. */
export function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Ledger / stock item named in the focused field (voucher lines, pickers), for Ctrl+O. */
function contextFromField(books: Books): RelatedContext {
  const el = document.activeElement;
  const host = el instanceof HTMLElement ? el.closest<HTMLElement>('[data-ivch-master]') : null;
  const [kind, id] = (host?.dataset.ivchMaster ?? '').split(':');
  if (kind === 'stockItem' && id) return { stockItemId: id };
  if (kind === 'ledger' && id) return { ledgerId: id };
  const value = el instanceof HTMLInputElement ? el.value.trim() : '';
  if (!value) return {};
  const ledger = books.ledgerByName(value);
  if (ledger) return { ledgerId: ledger.id };
  for (const s of books.stockItems.values()) if (s.data.name === value) return { stockItemId: s.id };
  return {};
}

/** Voucher type of the voucher on screen (its type caption, else the screen params). */
function voucherTypeOnScreen(books: Books, top: ScreenEntry): string | null {
  const caption = document
    .querySelector<HTMLElement>(
      '[data-testid="t-screen"] [data-testid="t-vch-type"], [data-testid="t-screen"] [data-testid="t-ivch-type"]',
    )
    ?.textContent?.trim();
  if (caption) {
    // The longest type name the caption starts with ("Sales" vs "Sales Order").
    let best: { id: string; len: number } | null = null;
    for (const t of books.voucherTypes.values())
      if (caption.startsWith(t.data.name) && (!best || t.data.name.length > best.len))
        best = { id: t.id, len: t.data.name.length };
    if (best) return best.id;
  }
  const p = top.params as { voucherTypeId?: string; voucherId?: string; base?: string };
  if (p.voucherTypeId) return p.voucherTypeId;
  if (p.voucherId) return books.voucherById.get(p.voucherId)?.data.voucherTypeId ?? null;
  if (p.base) return [...books.voucherTypes.values()].find((t) => t.data.base === p.base)?.id ?? null;
  return null;
}

export async function rewriteData(app: TallyApp): Promise<RewriteResult | null> {
  const companyId = app.companyId;
  const company = app.company;
  if (!companyId || !company) return null;
  const yes = await app.confirm('Rewrite data?', { title: company.data.name });
  if (!yes) return null;
  const t0 = performance.now();
  await app.store.flushed();
  const records = app.store.reindex(companyId);
  dropBooks(app.store, companyId);
  const books = getBooks(app.store, companyId);
  const issues = integrityIssues(books);
  const vouchers = books.vouchers.length;
  return {
    companyName: company.data.name,
    records,
    vouchers,
    masters: Math.max(0, records - vouchers - 1),
    ms: Math.round(performance.now() - t0),
    issues,
    at: new Date().toISOString(),
  };
}

export function ToolsLayer() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const top = nav.stack[nav.stack.length - 1]!;
  const [calcOpen, setCalcOpen] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const [history, setHistory] = useState<CalcLine[]>([]);
  /** The field that had the cursor when the calculator took it (gets it back on Esc / Ctrl+N). */
  const returnTo = useRef<HTMLElement | null>(null);

  const openCalc = useCallback(() => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && !el.closest('.t-calc')) returnTo.current = el;
    setCalcOpen(true);
    setFocusToken((n) => n + 1);
  }, []);

  const closeCalc = useCallback(() => {
    setCalcOpen(false);
    const el = returnTo.current;
    returnTo.current = null;
    requestAnimationFrame(() => {
      if (el && el.isConnected && el.getClientRects().length) {
        el.focus();
        if (el instanceof HTMLInputElement) el.select();
      } else if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.t-calc')) {
        document.activeElement.blur();
      }
    });
  }, []);

  const books = (): Books | null =>
    app.companyId && app.store.get(app.companyId) ? getBooks(app.store, app.companyId) : null;

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Ctrl+N':
          openCalc();
          return true;
        case 'Alt+C': {
          // Alt+C in an amount / quantity field opens the calculator (SPEC §4.5).
          const el = document.activeElement;
          if (
            el instanceof HTMLInputElement &&
            (el.classList.contains('t-amount') || el.classList.contains('t-number'))
          ) {
            openCalc();
            return true;
          }
          return false;
        }
        case 'Ctrl+K':
          void openLanguage(app, 'display');
          return true;
        case 'Ctrl+W':
          void openLanguage(app, 'entry');
          return true;
        case 'Ctrl+Alt+N':
          if (top.screen !== 'tools.notifications') nav.push('tools.notifications');
          return true;
        case 'Ctrl+Alt+B':
          if (top.screen !== 'tools.build-info') nav.push('tools.build-info');
          return true;
        case 'Ctrl+Alt+T':
          if (top.screen !== 'tools.tdl') nav.push('tools.tdl');
          return true;
        case 'Ctrl+Alt+R':
          if (!app.companyId) {
            app.notify('Open a company to rewrite its data (F3).', 'error');
            return true;
          }
          void rewriteData(app).then((result) => {
            if (!result) return;
            app.notify(
              result.issues.length
                ? `Data rewritten: ${result.issues.length} problem(s) found.`
                : `Data rewritten: ${result.records} records, no problems found.`,
              result.issues.length ? 'error' : 'success',
            );
            nav.push('tools.rewrite', { result });
          });
          return true;
        case 'Alt+4':
        case 'Ctrl+4': {
          const el = editableInput(document.activeElement);
          if (!el) return false;
          insertAtCaret(el, app.company?.data.currencySymbol || '₹');
          return true;
        }
        case 'Ctrl+O': {
          const b = books();
          if (!b) {
            app.notify('Open a company to see related reports (F3).', 'error');
            return true;
          }
          const fromParams = contextOf(top);
          const ctx =
            fromParams.ledgerId || fromParams.stockItemId || fromParams.groupId
              ? fromParams
              : contextFromField(b);
          const entries = relatedReports(b, top, ctx, (s) => Boolean(SCREENS[s]));
          void openRelatedReports(app, entries).then((e) => e && nav.push(e.screen, e.params));
          return true;
        }
        case 'Ctrl+Alt+U': {
          const b = books();
          if (!b || top.screen !== 'voucher.entry') {
            app.notify('Voucher No. Details is available while entering a voucher.', 'error');
            return true;
          }
          const vtId = voucherTypeOnScreen(b, top);
          if (!vtId) return true;
          const input = document.querySelector<HTMLInputElement>(
            '[data-testid="t-screen"] [data-testid="t-vch-number-input"], [data-testid="t-screen"] [data-testid="t-ivch-number-input"]',
          );
          void openVoucherNumberDetails(app, b, vtId, Boolean(input)).then((n) => {
            if (!n || !input || !input.isConnected) return;
            setInputValue(input, n);
            input.focus();
            app.notify(`Voucher No. ${n} will be used.`, 'success');
          });
          return true;
        }
        case 'Alt+L': {
          // Screens with a GSTIN field (ledger master) handle Alt+L themselves and fill the form.
          const el = editableInput(document.activeElement);
          const initial = el && /^[0-9A-Z]{2}/i.test(el.value) ? el.value : '';
          void validateGstinDialog(app, initial).then((info) => {
            if (!info) return;
            const check = validateGstin(info.gstin);
            app.notify(
              `GSTIN ${check.gstin} is valid — ${check.state ?? ''}${check.pan ? `, PAN ${check.pan}` : ''}.`,
              'success',
            );
          });
          return true;
        }
      }
      return false;
    },
    { priority: PRIORITY.global + 2 },
  );

  return calcOpen ? (
    <CalculatorPane history={history} onHistory={setHistory} focusToken={focusToken} onClose={closeCalc} />
  ) : null;
}
