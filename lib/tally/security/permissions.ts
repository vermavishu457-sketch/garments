/**
 * Security Control — the permission model (pure; no React, no store writes).
 *
 * A user role (TallyPrime "Security Level" / "User Role") is a base level plus two lists of
 * facilities, "Disallow the following Facilities" and "Allow the following Facilities". Each entry
 * is "<access>|<facility>":
 *
 *   access    all (All Rights) · create · alter · delete · display · print · export
 *   facility  vch:* | vch:<voucher type id>                     vouchers (cancel counts as delete)
 *             mst:* | mst:accounting|inventory|payroll|statutory masters
 *             rpt:* | rpt:financial|books|statements|inventory|gst|payroll|statutory|other   reports
 *             data:* | data:backup|restore|import|export|sync|repair                          Data menu
 *             cfg:* | cfg:features (F11) | cfg:configure (F12) | cfg:company (Company Alteration)
 *             sec:*                                                  Security Control itself
 *
 * Decision (isAllowed): the role's own lists first, most specific entry first (an exact facility
 * beats its "All …" entry; at the same level Disallow wins), then the base level's lists the same
 * way, then allowed. The predefined Owner may do everything. Print / export of a report also needs
 * Display. Back-dated vouchers: a role may limit how many days before today a voucher may be dated.
 */
import { addDays, formatDate, todayISO } from '../format';
import type { Kind, SecurityRole, TallyRecord } from '../types';

export type Access = 'all' | 'create' | 'alter' | 'delete' | 'display' | 'print' | 'export' | 'use';

export interface Action {
  access: Exclude<Access, 'all'>;
  facility: string;
}

export const ACCESS_LABELS: Record<Access, string> = {
  all: 'All Rights',
  create: 'Create',
  alter: 'Alter',
  delete: 'Delete',
  display: 'Display',
  print: 'Print',
  export: 'Export',
  use: 'Access',
};

/** Access types offered in the Disallow / Allow tables (TallyPrime "Type of Access"). */
export const ACCESS_CHOICES: Exclude<Access, 'use'>[] = [
  'all',
  'create',
  'alter',
  'delete',
  'display',
  'print',
  'export',
];

export const MASTER_GROUP_OF: Partial<Record<Kind, string>> = {
  group: 'accounting',
  ledger: 'accounting',
  voucherType: 'accounting',
  currency: 'accounting',
  costCategory: 'accounting',
  costCentre: 'accounting',
  budget: 'accounting',
  scenario: 'accounting',
  stockGroup: 'inventory',
  stockCategory: 'inventory',
  unit: 'inventory',
  godown: 'inventory',
  stockItem: 'inventory',
  employeeGroup: 'payroll',
  employee: 'payroll',
  payHead: 'payroll',
  attendanceType: 'payroll',
  tdsNature: 'statutory',
  tcsNature: 'statutory',
  gstPortal: 'statutory',
};

/** Fixed facilities (vouchers are listed per voucher type by the UI). */
export const FACILITIES: { id: string; label: string; section: string }[] = [
  { id: 'vch:*', label: 'All Vouchers', section: 'Vouchers' },
  { id: 'mst:*', label: 'All Masters', section: 'Masters' },
  { id: 'mst:accounting', label: 'Accounting Masters', section: 'Masters' },
  { id: 'mst:inventory', label: 'Inventory Masters', section: 'Masters' },
  { id: 'mst:payroll', label: 'Payroll Masters', section: 'Masters' },
  { id: 'mst:statutory', label: 'Statutory Masters', section: 'Masters' },
  { id: 'rpt:*', label: 'All Reports', section: 'Reports' },
  { id: 'rpt:financial', label: 'Financial Statements', section: 'Reports' },
  { id: 'rpt:books', label: 'Account Books', section: 'Reports' },
  { id: 'rpt:statements', label: 'Statements of Accounts', section: 'Reports' },
  { id: 'rpt:inventory', label: 'Inventory Reports', section: 'Reports' },
  { id: 'rpt:gst', label: 'GST Reports', section: 'Reports' },
  { id: 'rpt:payroll', label: 'Payroll Reports', section: 'Reports' },
  { id: 'rpt:statutory', label: 'Statutory Reports (TDS, TCS, PF, ESI, PT)', section: 'Reports' },
  { id: 'rpt:other', label: 'Other Reports', section: 'Reports' },
  { id: 'data:*', label: 'Data Menu (all)', section: 'Data' },
  { id: 'data:backup', label: 'Backup', section: 'Data' },
  { id: 'data:restore', label: 'Restore', section: 'Data' },
  { id: 'data:import', label: 'Import', section: 'Data' },
  { id: 'data:export', label: 'Export', section: 'Data' },
  { id: 'data:sync', label: 'Synchronisation', section: 'Data' },
  { id: 'data:repair', label: 'Repair', section: 'Data' },
  { id: 'cfg:*', label: 'Company Settings (all)', section: 'Company' },
  { id: 'cfg:features', label: 'Company Features (F11)', section: 'Company' },
  { id: 'cfg:configure', label: 'Configuration (F12)', section: 'Company' },
  { id: 'cfg:company', label: 'Company Alteration', section: 'Company' },
  { id: 'sec:*', label: 'Security Control (Users, Roles, TallyVault)', section: 'Company' },
];

/** Which access types make sense for a facility (the UI filters the list by them). */
export function accessesOf(facility: string): Exclude<Access, 'use'>[] {
  const area = facility.split(':')[0];
  if (area === 'vch') return ['all', 'create', 'alter', 'delete', 'print'];
  if (area === 'mst') return ['all', 'create', 'alter', 'delete'];
  if (area === 'rpt') return ['all', 'display', 'print', 'export'];
  return ['all'];
}

/** Predefined Data Entry level: enter vouchers and masters; no alteration, deletion, figures or setup. */
export const DATA_ENTRY_DISALLOW: string[] = [
  'alter|vch:*',
  'delete|vch:*',
  'alter|mst:*',
  'delete|mst:*',
  'display|rpt:financial',
  'export|rpt:*',
  'all|data:*',
  'all|cfg:*',
  'all|sec:*',
];

export const PRESET_ROLES: { key: 'owner' | 'data-entry'; role: SecurityRole }[] = [
  {
    key: 'owner',
    role: { name: 'Owner', base: 'owner', allow: [], disallow: [], predefined: true },
  },
  {
    key: 'data-entry',
    role: {
      name: 'Data Entry',
      base: 'data-entry',
      allow: [],
      disallow: [...DATA_ENTRY_DISALLOW],
      predefined: true,
    },
  },
];

export function parseEntry(entry: string): { access: Access; facility: string } | null {
  const i = entry.indexOf('|');
  if (i <= 0) return null;
  const access = entry.slice(0, i) as Access;
  const facility = entry.slice(i + 1);
  if (!(access in ACCESS_LABELS) || !facility) return null;
  return { access, facility };
}

export function entryOf(access: Access, facility: string): string {
  return `${access}|${facility}`;
}

/** 2 = exact facility, 1 = its "All …" (area:*), 0 = no match. */
function matchLevel(entry: string, action: Action): 0 | 1 | 2 {
  const e = parseEntry(entry);
  if (!e) return 0;
  if (e.access !== 'all' && e.access !== action.access) return 0;
  if (e.facility === action.facility) return 2;
  const area = action.facility.split(':')[0];
  return e.facility === `${area}:*` ? 1 : 0;
}

function decide(allow: readonly string[], disallow: readonly string[], action: Action): boolean | null {
  for (const level of [2, 1] as const) {
    if (disallow.some((e) => matchLevel(e, action) === level)) return false;
    if (allow.some((e) => matchLevel(e, action) === level)) return true;
  }
  return null;
}

/** The lists a role inherits from its base level. */
function baseLists(role: SecurityRole): { allow: string[]; disallow: string[] } {
  if (role.base === 'data-entry' && !role.predefined) return { allow: [], disallow: DATA_ENTRY_DISALLOW };
  return { allow: [], disallow: [] };
}

export function isOwner(role: SecurityRole | null | undefined): boolean {
  return Boolean(role && role.base === 'owner' && role.predefined);
}

/** May a user with this role do this? (A user without a role is treated as Data Entry.) */
export function isAllowed(role: SecurityRole | null | undefined, action: Action): boolean {
  const r: SecurityRole = role ?? PRESET_ROLES[1]!.role;
  if (isOwner(r)) return true;
  if ((action.access === 'print' || action.access === 'export') && action.facility.startsWith('rpt:')) {
    if (!isAllowed(r, { access: 'display', facility: action.facility })) return false;
  }
  const own = decide(r.allow ?? [], r.disallow ?? [], action);
  if (own !== null) return own;
  const base = baseLists(r);
  return decide(base.allow, base.disallow, action) ?? true;
}

/* ------------------------------------------------------------ screens → action */

const REPORT_GROUPS: [RegExp, string][] = [
  [
    /^report\.(balance-sheet|profit-loss|trial-balance|ratio|cash-flow|funds-flow|dashboard|group-summary|budgets)$/,
    'financial',
  ],
  [/^report\.(gst|einvoice|eway)/, 'gst'],
  [
    /^report\.(pay-|payroll|attendance|employee|pf|esi|pt-|professional-tax|income-tax|form-?16|gratuity)/,
    'payroll',
  ],
  [/^report\.(tds|tcs|form-?26|form-?27|challan|statutory)/, 'statutory'],
  [/^report\.(stock|godown|batch|movement|negative-stock|reorder|job-work|material)/, 'inventory'],
  [
    /^report\.(outstanding|bills|ageing|interest|cost-centre|voucher-clearing|order-outstanding)/,
    'statements',
  ],
  [
    /^report\.(daybook|account-books|cash-bank|ledger|group-vouchers|register|list-of-accounts|statistics|exception|negative-ledgers|edit-log)/,
    'books',
  ],
  [/^utility\.(banking|brs|cheque-register|deposit-slip|post-dated)$/, 'books'],
];

/** Screens that only pick something (they lead to a checked screen). */
const NEUTRAL_SCREENS =
  /^(report\.(more|pick-|payroll-pick)|masters\.(create|alter|chart)$|master\.pick$|voucher\.other$|gateway$|help\.|company\.(select|create)$|not-relevant$)/;

export function reportGroupOf(screen: string): string | null {
  if (NEUTRAL_SCREENS.test(screen)) return null;
  for (const [re, group] of REPORT_GROUPS) if (re.test(screen)) return group;
  return screen.startsWith('report.') ? 'other' : null;
}

const MASTER_SCREENS: Record<string, { access: Action['access']; group: string }> = {
  'priceLevels.edit': { access: 'alter', group: 'inventory' },
  'priceList.edit': { access: 'alter', group: 'inventory' },
  'stockItem.bom': { access: 'alter', group: 'inventory' },
  'payroll.salary': { access: 'alter', group: 'payroll' },
  'utility.interest-params': { access: 'alter', group: 'accounting' },
};

/** The action a screen needs before it may open (null = no check). */
export function screenAction(screen: string, params: Record<string, unknown> | undefined): Action | null {
  if (NEUTRAL_SCREENS.test(screen)) return null;
  switch (screen) {
    case 'features':
      return { access: 'use', facility: 'cfg:features' };
    case 'configure':
      return { access: 'use', facility: 'cfg:configure' };
    case 'company.alter':
      return { access: 'use', facility: 'cfg:company' };
  }
  if (screen.startsWith('data.')) {
    const what = screen.slice(5);
    return {
      access: 'use',
      facility: `data:${['backup', 'restore', 'import', 'export', 'sync', 'repair'].includes(what) ? what : '*'}`,
    };
  }
  if (screen.startsWith('security.'))
    return screen === 'security.vault-locked' ? null : { access: 'use', facility: 'sec:*' };
  if (screen === 'voucher.entry') {
    const typeId = typeof params?.voucherTypeId === 'string' ? params.voucherTypeId : null;
    // Opening an existing voucher is display; altering / deleting it is checked when it is saved.
    if (params?.voucherId || !typeId) return null;
    return { access: 'create', facility: `vch:${typeId}` };
  }
  const fixed = MASTER_SCREENS[screen];
  if (fixed) return { access: fixed.access, facility: `mst:${fixed.group}` };
  const m = /^([a-zA-Z]+)\.(create|alter)$/.exec(screen);
  if (m && m[1] !== 'company' && m[1] !== 'voucher') {
    const group = MASTER_GROUP_OF[m[1] as Kind] ?? 'other';
    return { access: m[2] as 'create' | 'alter', facility: `mst:${group}` };
  }
  const report = reportGroupOf(screen);
  if (report) return { access: 'display', facility: `rpt:${report}` };
  return null;
}

/* ---------------------------------------------------------- writes → actions */

export interface WriteCheck {
  action: Action;
  /** Voucher date checked against the role's back-dated days. */
  date?: string;
  what: string;
}

/** What a local write does, for the permission check (null = always allowed, e.g. the edit log). */
export function writeAction(record: TallyRecord, prev: TallyRecord | undefined): WriteCheck | null {
  const live = prev && !prev.deleted ? prev : undefined;
  if (record.kind === 'editLog') return null;
  if (record.kind === 'voucher') {
    const d = (record.deleted ? live?.data : record.data) as
      { voucherTypeId?: string; date?: string; isCancelled?: boolean } | undefined;
    const before = live?.data as { isCancelled?: boolean } | undefined;
    const facility = `vch:${d?.voucherTypeId ?? '*'}`;
    if (record.deleted) return live ? { action: { access: 'delete', facility }, what: 'delete' } : null;
    if (!live) return { action: { access: 'create', facility }, date: d?.date, what: 'create' };
    if (d?.isCancelled && !before?.isCancelled)
      return { action: { access: 'delete', facility }, what: 'cancel' };
    return { action: { access: 'alter', facility }, date: d?.date, what: 'alter' };
  }
  if (record.kind === 'securityRole' || record.kind === 'securityUser') {
    return { action: { access: 'use', facility: 'sec:*' }, what: 'change Security Control' };
  }
  if (record.kind === 'company') {
    if (record.deleted)
      return live ? { action: { access: 'use', facility: 'cfg:company' }, what: 'delete the company' } : null;
    const was = Boolean((live?.data as { securityControl?: boolean } | undefined)?.securityControl);
    const now = Boolean((record.data as { securityControl?: boolean }).securityControl);
    return live && was !== now
      ? { action: { access: 'use', facility: 'sec:*' }, what: 'change Security Control' }
      : null;
  }
  const group = MASTER_GROUP_OF[record.kind] ?? 'other';
  const access = record.deleted ? 'delete' : live ? 'alter' : 'create';
  if (record.deleted && !live) return null;
  return { action: { access, facility: `mst:${group}` }, what: access };
}

/** "Back-dated vouchers are allowed only for the last N day(s)" — null when the date is fine. */
export function backDateProblem(
  role: SecurityRole | null | undefined,
  date: string | undefined,
  today = todayISO(),
): string | null {
  if (!role || isOwner(role) || !date) return null;
  const days = role.backDays;
  if (days === null || days === undefined || days < 0) return null;
  const earliest = addDays(today, -days);
  if (date >= earliest) return null;
  return days === 0
    ? `Back-dated vouchers are not allowed for your user role (voucher date ${formatDate(date)}).`
    : `Back-dated vouchers are allowed only up to ${days} day(s) before today (earliest ${formatDate(earliest)}).`;
}

/** Human text for a refused action, e.g. "delete Payment vouchers", "open Balance Sheet". */
export function describeAction(
  action: Action,
  names: { voucherType?: (id: string) => string | undefined } = {},
): string {
  const [area, rest] = action.facility.split(':') as [string, string];
  const label = FACILITIES.find((f) => f.id === action.facility)?.label;
  if (area === 'vch') {
    const type = rest === '*' ? 'vouchers' : `${names.voucherType?.(rest) ?? 'these'} vouchers`;
    return `${ACCESS_LABELS[action.access].toLowerCase()} ${type}`;
  }
  if (area === 'mst')
    return `${ACCESS_LABELS[action.access].toLowerCase()} ${(label ?? 'masters').toLowerCase()}`;
  if (area === 'rpt') return `${ACCESS_LABELS[action.access].toLowerCase()} ${label ?? 'reports'}`;
  if (area === 'data') return `use ${label ?? 'the Data menu'}`;
  if (area === 'cfg') return `use ${label ?? 'company settings'}`;
  return 'use Security Control';
}
