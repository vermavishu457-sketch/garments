'use client';

/**
 * Help (F1): Keyboard Shortcuts (filter as you type) and About.
 */
import './utilities.css';
import { useMemo, useRef, useState } from 'react';
import { formatDateWithDay } from '@/lib/tally/format';
import { useButtons, useStoreVersion, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { InfoRows } from './fields';

export interface ShortcutGroup {
  title: string;
  items: [key: string, action: string][];
}

/** TallyPrime keyboard shortcuts as implemented here (UI spec §4). */
export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: 'Global / navigation',
    items: [
      ['Enter', 'Accept the field and move to the next; open the selected menu item; drill down in reports'],
      ['Esc', 'Go back / close the screen (asks "Quit?" when there are unsaved changes)'],
      ['Ctrl+Q', 'Quit the screen'],
      ['Ctrl+A', 'Accept / save the screen'],
      ['Up / Down', 'Previous / next field or line'],
      ['Tab / Shift+Tab', 'Next / previous field'],
      ['Home / End, PgUp / PgDn', 'First / last line of a list; scroll reports'],
      ['Ctrl+Home / Ctrl+End', 'First / last field or line'],
      ['Backspace', 'Delete typed text; on an empty field, go back to the previous field'],
      ['Hot-key letter', 'Open the menu item whose letter is highlighted (Gateway, menus)'],
      ['Alt+C', 'Create a master from a list ("List of …")'],
      ['Ctrl+S', 'Save all changes (to the cloud when signed in)'],
    ],
  },
  {
    title: 'Top menu',
    items: [
      ['Alt+K', 'K: Company — create, alter, select, shut, features'],
      ['Alt+Y', 'Y: Data — backup, restore, repair, synchronisation'],
      ['Alt+Z', 'Z: Exchange — save to / get latest from the cloud'],
      ['Alt+G', 'G: Go To — open any report or screen'],
      ['Ctrl+G', 'Switch To — like Go To, closing the current screen'],
      ['Alt+O', 'O: Import — Open Tally File (XML), masters, transactions, bank statement'],
      ['Alt+E', 'E: Export menu'],
      ['Ctrl+E', 'Export the current report (CSV, Excel, JSON, PDF)'],
      ['Alt+M', 'M: Share menu'],
      ['Ctrl+M', 'E-mail / share the current report'],
      ['Ctrl+Alt+W', 'WhatsApp the current report'],
      ['Alt+P', 'P: Print menu'],
      ['Ctrl+P', 'Print the current report or voucher'],
      ['F1', 'Help menu'],
      ['F11', 'Company Features'],
      ['F12', 'Configure'],
    ],
  },
  {
    title: 'Company, date and period',
    items: [
      ['F2', 'Change the current date'],
      ['Alt+F2', 'Change the period'],
      ['F3', 'Select / change company'],
      ['Ctrl+F3', 'Shut the current company'],
      ['F10', 'Other vouchers / other masters'],
    ],
  },
  {
    title: 'Opening vouchers',
    items: [
      ['F4', 'Contra'],
      ['F5', 'Payment'],
      ['F6', 'Receipt'],
      ['F7', 'Journal'],
      ['F8', 'Sales'],
      ['F9', 'Purchase'],
      ['Alt+F5', 'Debit Note'],
      ['Alt+F6', 'Credit Note'],
      ['Alt+F7', 'Stock Journal'],
      ['Alt+F8', 'Delivery Note'],
      ['Alt+F9', 'Receipt Note'],
      ['Ctrl+F5', 'Rejection Out'],
      ['Ctrl+F6', 'Rejection In'],
      ['Ctrl+F7', 'Physical Stock'],
      ['Ctrl+F8', 'Sales Order'],
      ['Ctrl+F9', 'Purchase Order'],
      ['Ctrl+F4', 'Payroll'],
      ['F10', 'Other vouchers list'],
    ],
  },
  {
    title: 'Voucher and master entry',
    items: [
      ['Ctrl+A', 'Save the voucher or master'],
      ['Ctrl+H', 'Change mode (Item / Accounting Invoice / As Voucher; Single ↔ Double entry)'],
      ['Alt+C', 'Create a master from a field'],
      ['Ctrl+Enter', 'Alter the master in the current field'],
      ['Alt+D', 'Delete the voucher / master (alteration)'],
      ['Alt+X', 'Cancel the voucher'],
      ['Ctrl+D', 'Remove the current item / ledger line'],
      ['Ctrl+R', 'Repeat the narration of the previous voucher of this type'],
      ['Alt+R', 'Repeat the narration of this party'],
      ['Ctrl+T', 'Mark the voucher post-dated'],
      ['Ctrl+L', 'Mark the voucher optional'],
      ['Ctrl+I', 'More details'],
      ['Alt+A', 'GST tax analysis'],
      ['Page Up / Page Down', 'Previous / next voucher or master'],
      ['Y / N', 'Answer the "Accept?" / "Quit?" box (Enter = Yes, Esc = No)'],
      ['D / C (or B / T)', 'Set the Dr / Cr side in the Dr/Cr column'],
    ],
  },
  {
    title: 'Reports',
    items: [
      ['Enter', 'Drill down (last level opens the voucher / master)'],
      ['Esc', 'Go back one level'],
      ['Alt+F1 / Alt+F5', 'Detailed / condensed'],
      ['Shift+Enter', 'Expand / collapse the selected line'],
      ['F4', 'Change the context (voucher type, group, ledger …)'],
      ['F5 – F10', 'Report views (ledger-wise, monthly, valuation …)'],
      ['Ctrl+B', 'Basis of values'],
      ['Ctrl+H', 'Change view'],
      ['Ctrl+J', 'Exception reports'],
      ['Ctrl+F', 'Apply filter'],
      ['Alt+C / Alt+A / Alt+D / Alt+N', 'New / alter / delete / auto column'],
      ['Alt+A / Alt+I / Alt+2', 'Add / insert / duplicate voucher'],
      ['Ctrl+R / Ctrl+U / Alt+U', 'Hide line / restore last / restore all'],
      ['Space', 'Select / deselect a line'],
      ['Ctrl+Space', 'Select all'],
      ['+ / −', 'Next / previous date, ledger or report'],
      ['F12', 'Configure the report'],
      ['Ctrl+E / Ctrl+M / Ctrl+P', 'Export / e-mail / print the report'],
    ],
  },
  {
    title: 'Banking',
    items: [
      ['F4', 'Change the bank (Bank Reconciliation, Cheque Register, Deposit Slip)'],
      ['Enter / Up / Down', 'Move between bank dates (Bank Reconciliation)'],
      ['Alt+S', 'Set the bank date from the voucher / instrument date'],
      ['Alt+O', 'Import a bank statement and match it'],
      ['Ctrl+Enter', 'Open the voucher of the line'],
      ['F12', 'Show / hide reconciled transactions'],
      ['Ctrl+A', 'Save the bank dates'],
    ],
  },
];

export function HelpShortcuts() {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SHORTCUTS;
    return SHORTCUTS.map((g) => ({
      ...g,
      items: g.items.filter(
        ([k, a]) =>
          k.toLowerCase().includes(q) || a.toLowerCase().includes(q) || g.title.toLowerCase().includes(q),
      ),
    })).filter((g) => g.items.length);
  }, [query]);
  const count = groups.reduce((n, g) => n + g.items.length, 0);

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  useKeys((k) => {
    if (k.combo === 'Esc' && query) {
      setQuery('');
      return true;
    }
    if (k.char && !k.inInput) {
      inputRef.current?.focus();
      setQuery((q) => q + k.char);
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title: 'Keyboard Shortcuts',
    columns: ['Context', 'Key', 'Action'],
    rows: groups.flatMap((g) => g.items.map(([k, a]) => [g.title, k, a])),
  }));

  return (
    <div className="t-shortcuts" data-testid="t-shortcuts">
      <div className="t-shortcuts-search">
        <span>Find</span>
        <span className="t-colon">:</span>
        <input
          ref={inputRef}
          className="t-input"
          value={query}
          autoFocus
          placeholder="Type a key or an action, e.g. “Ctrl+E” or “export”"
          aria-label="Find a shortcut"
          onChange={(e) => setQuery(e.target.value)}
          data-testid="t-shortcuts-find"
        />
        <span className="t-muted">{count} shortcut(s)</span>
      </div>
      <div className="t-shortcuts-list">
        {groups.length === 0 ? <p className="t-ut-note">No shortcut matches “{query}”.</p> : null}
        {groups.map((g) => (
          <section key={g.title} className="t-shortcuts-group">
            <div className="t-shortcuts-group-title">{g.title}</div>
            {g.items.map(([k, a]) => (
              <div key={`${g.title}${k}${a}`} className="t-shortcuts-row">
                <span className="t-shortcuts-key">{k}</span>
                <span>{a}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

export function HelpAbout() {
  const app = useTally();
  useStoreVersion();
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  const companies = app.store.companies();
  return (
    <div className="t-ut-page" data-testid="t-about">
      <div className="t-form-title">About</div>
      <InfoRows
        rows={[
          ['Product', `${app.brand} · Accounts`],
          ['Style', 'TallyPrime-compatible keyboard accounting'],
          ['Mode', app.mode === 'cloud' ? 'Cloud (synchronised)' : 'Local (this browser)'],
          ['User', app.user.email ? `${app.user.name} (${app.user.email})` : app.user.name],
          ['Companies', companies.map((c) => c.data.name).join(', ') || 'None'],
          ['Records on this computer', app.store.size().toLocaleString('en-IN')],
          ['Current date', formatDateWithDay(app.date)],
          [
            'Tally data',
            'Opens XML exported from TallyPrime / Tally.ERP 9 (Alt+O) and exports back to Tally XML (Alt+E)',
          ],
        ]}
      />
      <p className="t-ut-note">
        TallyPrime and Tally.ERP 9 are trademarks of Tally Solutions Pvt. Ltd. This software is not made by or
        affiliated with Tally Solutions. Press F1 → Keyboard Shortcuts for the list of keys. Press Esc to go
        back.
      </p>
    </div>
  );
}
