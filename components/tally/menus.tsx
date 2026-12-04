'use client';

/**
 * Top menu bar: K: Company, Y: Data, Z: Exchange, G: Go To, O: Import, E: Export,
 * M: Share, P: Print, F1: Help. Each opens a dropdown (MenuPanel) with Alt+<key>.
 * Go To (Alt+G) opens the search list directly.
 *
 * Items follow TallyPrime's drop-downs (UI spec §2.2 / §5.3); only features that
 * exist here are listed. "Current" items run the app-wide keys (Ctrl+E export,
 * Ctrl+M e-mail, Ctrl+Alt+W WhatsApp, Ctrl+P print) handled by
 * screens/utilities/GlobalUtilityKeys (screens may handle them first).
 */
import type { MenuItem } from './ui/MenuPanel';
import type { Nav, TallyApp } from './core/app';
import { securityMenuItems } from './screens/security/runtime';

export interface TopMenuCtx {
  app: TallyApp;
  nav: Nav;
  /** Run a key as if pressed on the current screen (e.g. "Alt+P" print). */
  press: (combo: string) => void;
}

export interface TopMenuDef {
  /** Letter shown before the label ("K"), or "F1". */
  key: string;
  /** Keyboard combo that opens it. */
  combo: string;
  label: string;
  /** Dropdown title. */
  title: string;
  /** null → no dropdown (handled specially, e.g. Go To). */
  items: ((ctx: TopMenuCtx) => MenuItem[]) | null;
}

function getLatest(app: TallyApp): void {
  if (!app.sync.enabled) {
    app.notify('Cloud sync is not configured — the books live only in this browser.', 'error');
    return;
  }
  app.sync
    .pull()
    .then((n) =>
      app.notify(n ? `Downloaded ${n} change(s).` : 'You already have the latest data.', 'success'),
    )
    .catch((e: unknown) =>
      app.notify(`Could not download: ${e instanceof Error ? e.message : String(e)}`, 'error'),
    );
}

export const TOP_MENUS: TopMenuDef[] = [
  {
    key: 'K',
    combo: 'Alt+K',
    label: 'Company',
    title: 'Company',
    items: ({ app, nav }) => [
      { type: 'header', label: 'COMPANY' },
      { label: 'Create', hotkey: 'c', action: () => nav.push('company.create') },
      {
        label: 'Alter',
        hotkey: 'a',
        // A Group Company is altered in its own screen (company-tools).
        action: () =>
          app.company?.data.groupOf
            ? nav.push('company.group', { id: app.companyId })
            : nav.push('company.alter'),
        disabled: !app.companyId,
      },
      // company-tools: Group Company (Alt+R in Company Creation) and a company from existing masters.
      { label: 'Create Group Company', hotkey: 'r', action: () => nav.push('company.group') },
      { label: 'Create from Masters', hotkey: 'm', action: () => nav.push('company.from-masters') },
      { type: 'gap' },
      { label: 'Select', hotkey: 's', hint: 'Alt+F3', action: () => nav.push('company.select') },
      {
        label: 'Shut',
        hotkey: 'h',
        hint: 'Ctrl+F3',
        disabled: !app.companyId,
        action: () => {
          app.selectCompany(null);
          nav.home();
        },
      },
      { label: 'Change Company', hotkey: 'g', hint: 'F3', action: () => nav.push('company.select') },
      // security: Users and Passwords, User Roles, Change User, TallyVault.
      ...securityMenuItems({ app, nav }),
      { type: 'header', label: 'SETTINGS' },
      {
        label: 'Features',
        hotkey: 'f',
        hint: 'F11',
        action: () => nav.push('features'),
        disabled: !app.companyId,
      },
      {
        label: 'Configure',
        hotkey: 'o',
        hint: 'F12',
        action: () => nav.push('configure'),
        disabled: !app.companyId,
      },
    ],
  },
  {
    key: 'Y',
    combo: 'Alt+Y',
    label: 'Data',
    title: 'Data',
    items: ({ app, nav }) => [
      { type: 'header', label: 'DATA' },
      { label: 'Backup', hotkey: 'b', action: () => nav.push('data.backup') },
      { label: 'Restore', hotkey: 'r', action: () => nav.push('data.restore') },
      { type: 'gap' },
      { label: 'Repair', hotkey: 'p', action: () => nav.push('data.repair') },
      { label: 'Split', hotkey: 'l', action: () => nav.push('data.split') },
      { label: 'Synchronisation Status', hotkey: 's', action: () => nav.push('data.sync') },
      { type: 'header', label: 'EXCEPTIONS' },
      {
        label: 'All Exceptions',
        hotkey: 'x',
        action: () => nav.push('report.exceptions'),
        disabled: !app.companyId,
      },
      { type: 'header', label: 'TALLY DATA' },
      {
        label: 'Open Tally File (XML)',
        hotkey: 'o',
        action: () => nav.push('data.import', { type: 'tally' }),
      },
      {
        label: 'Export in Tally Format (XML)',
        hotkey: 'e',
        action: () => nav.push('data.export', { type: 'tally' }),
        disabled: !app.companyId,
      },
    ],
  },
  {
    key: 'Z',
    combo: 'Alt+Z',
    label: 'Exchange',
    title: 'Exchange',
    items: ({ app, nav }) => [
      { type: 'header', label: 'SYNCHRONISATION' },
      { label: 'Data Synchronisation', hotkey: 'd', action: () => nav.push('data.sync') },
      { label: 'Send (Save to cloud)', hotkey: 's', hint: 'Ctrl+S', action: () => void app.save() },
      {
        label: 'Receive (Get latest)',
        hotkey: 'r',
        action: () => getLatest(app),
        disabled: !app.sync.enabled,
      },
    ],
  },
  { key: 'G', combo: 'Alt+G', label: 'Go To', title: 'Go To', items: null },
  {
    key: 'O',
    combo: 'Alt+O',
    label: 'Import',
    title: 'Import',
    items: ({ app, nav }) => [
      { type: 'header', label: 'TALLY' },
      {
        label: 'Open Tally File (XML)',
        hotkey: 'o',
        action: () => nav.push('data.import', { type: 'tally' }),
      },
      { type: 'header', label: 'IMPORT' },
      { label: 'Masters', hotkey: 'm', action: () => nav.push('data.import', { type: 'masters' }) },
      { label: 'Transactions', hotkey: 't', action: () => nav.push('data.import', { type: 'transactions' }) },
      {
        label: 'Bank Statement',
        hotkey: 'b',
        action: () => nav.push('data.import', { type: 'bank' }),
        disabled: !app.companyId,
      },
      { type: 'header', label: 'BACKUP' },
      { label: 'Restore Backup', hotkey: 'r', action: () => nav.push('data.restore') },
    ],
  },
  {
    key: 'E',
    combo: 'Alt+E',
    label: 'Export',
    title: 'Export',
    items: ({ app, nav, press }) => [
      { type: 'header', label: 'EXPORT' },
      { label: 'Current', hotkey: 'c', hint: 'Ctrl+E', action: () => press('Ctrl+E') },
      {
        label: 'Others',
        hotkey: 'o',
        action: () => nav.push('export.others'),
        disabled: !app.companyId,
      },
      { type: 'gap' },
      {
        label: 'Masters',
        hotkey: 'm',
        action: () => nav.push('data.export', { type: 'masters' }),
        disabled: !app.companyId,
      },
      {
        label: 'Transactions',
        hotkey: 't',
        action: () => nav.push('data.export', { type: 'transactions' }),
        disabled: !app.companyId,
      },
      {
        label: 'Tally Format (XML)',
        hotkey: 'x',
        action: () => nav.push('data.export', { type: 'tally' }),
        disabled: !app.companyId,
      },
      { type: 'header', label: 'BACKUP' },
      { label: 'Backup', hotkey: 'b', action: () => nav.push('data.backup') },
    ],
  },
  {
    key: 'M',
    combo: 'Alt+M',
    label: 'Share',
    title: 'Share',
    items: ({ press }) => [
      { type: 'header', label: 'E-MAIL' },
      { label: 'E-mail Current', hotkey: 'e', hint: 'Ctrl+M', action: () => press('Ctrl+M') },
      { type: 'header', label: 'WHATSAPP' },
      { label: 'WhatsApp Current', hotkey: 'w', hint: 'Ctrl+Alt+W', action: () => press('Ctrl+Alt+W') },
    ],
  },
  {
    key: 'P',
    combo: 'Alt+P',
    label: 'Print',
    title: 'Print',
    items: ({ app, nav, press }) => [
      { type: 'header', label: 'PRINT' },
      { label: 'Current', hotkey: 'c', hint: 'Ctrl+P', action: () => press('Ctrl+P') },
      { type: 'header', label: 'OTHERS' },
      {
        label: 'Multi Voucher',
        hotkey: 'm',
        action: () => nav.push('export.multi-voucher'),
        disabled: !app.companyId,
      },
    ],
  },
  {
    key: 'F1',
    combo: 'F1',
    label: 'Help',
    title: 'Help',
    items: ({ app, nav }) => [
      { type: 'header', label: 'HELP' },
      { label: 'Keyboard Shortcuts', hotkey: 'k', hint: 'Ctrl+F1', action: () => nav.push('help.shortcuts') },
      { type: 'gap' },
      { label: 'Troubleshooting (Repair)', hotkey: 'r', action: () => nav.push('data.repair') },
      {
        label: 'Settings',
        hotkey: 's',
        hint: 'F12',
        action: () => nav.push('configure'),
        disabled: !app.companyId,
      },
      { type: 'gap' },
      { label: 'About', hotkey: 'b', action: () => nav.push('help.about') },
    ],
  },
];
