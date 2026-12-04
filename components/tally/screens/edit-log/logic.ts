/**
 * Edit Log screens — pure helpers (no React): labels, the rows of the Voucher / Master Edit
 * Log lists, and the read-only field list of a master version. Unit tested in
 * tests/unit/tally-edit-log.test.ts.
 */
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatDate, formatDrCr } from '@/lib/tally/format';
import { ACTION_LABEL, type LoggedRecord, type VersionAction } from '@/lib/tally/store/edit-log';
import type { ISODate, Kind, Voucher } from '@/lib/tally/types';

/** Singular label of each kind (Master Edit Log "Type" column, version titles). */
export const KIND_ONE: Record<Kind, string> = {
  company: 'Company',
  group: 'Group',
  ledger: 'Ledger',
  voucherType: 'Voucher Type',
  currency: 'Currency',
  costCategory: 'Cost Category',
  costCentre: 'Cost Centre',
  stockGroup: 'Stock Group',
  stockCategory: 'Stock Category',
  unit: 'Unit',
  godown: 'Godown',
  stockItem: 'Stock Item',
  voucher: 'Voucher',
  budget: 'Budget',
  scenario: 'Scenario',
  employeeGroup: 'Employee Group',
  employee: 'Employee',
  payHead: 'Pay Head',
  attendanceType: 'Attendance/Production Type',
  gstPortal: 'GST Portal Data',
  editLog: 'Edit Log Entry',
  tdsNature: 'TDS Nature of Payment',
  tcsNature: 'TCS Nature of Goods',
  securityRole: 'Security Level',
  securityUser: 'User',
};

/** Master Edit Log sections, in TallyPrime's List of Masters order. Unknown kinds go last. */
export const MASTER_SECTIONS: readonly Kind[] = [
  'company',
  'group',
  'ledger',
  'currency',
  'voucherType',
  'costCategory',
  'costCentre',
  'budget',
  'scenario',
  'stockGroup',
  'stockCategory',
  'stockItem',
  'unit',
  'godown',
  'employeeGroup',
  'employee',
  'payHead',
  'attendanceType',
  'tdsNature',
  'tcsNature',
  'securityRole',
];

export function actionLabel(a: VersionAction): string {
  return ACTION_LABEL[a];
}

/** "4-Dec-26" and "10:15:30" of an ISO timestamp (local time). */
export function stamp(at: string | null | undefined): { date: string; time: string } {
  if (!at) return { date: '', time: '' };
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const iso: ISODate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  return { date: formatDate(iso), time };
}

/** Display name of a master's data (ledger / group / item … name, currency symbol). */
export function masterName(data: unknown): string {
  const d = (data ?? {}) as { name?: unknown; symbol?: unknown; formalName?: unknown };
  return String(d.name ?? d.formalName ?? d.symbol ?? '').trim() || '(no name)';
}

/** Date / particulars / type / number of a voucher's data (names from the books; '' when gone). */
export function voucherInfo(
  books: Books,
  data: Voucher,
): { date: ISODate; particulars: string; type: string; number: string } {
  const name = (id: string | null | undefined) => (id ? (books.ledgers.get(id)?.data.name ?? '') : '');
  let particulars = name(data.partyLedgerId);
  if (!particulars) {
    const first = data.ledgerEntries?.find((e) => e.amount > 0) ?? data.ledgerEntries?.[0] ?? undefined;
    particulars = name(first?.ledgerId);
  }
  if (!particulars && data.inventoryEntries?.length)
    particulars = books.stockItems.get(data.inventoryEntries[0]!.stockItemId)?.data.name ?? '';
  return {
    date: data.date,
    particulars,
    type: books.voucherTypes.get(data.voucherTypeId)?.data.name ?? '',
    number: data.number ?? '',
  };
}

/** Rows of the Voucher Edit Log for a period (voucher date), oldest first. */
export function voucherLogRows(
  books: Books,
  records: readonly LoggedRecord[],
  from: ISODate,
  to: ISODate,
): (LoggedRecord & { info: ReturnType<typeof voucherInfo> })[] {
  const out: (LoggedRecord & { info: ReturnType<typeof voucherInfo> })[] = [];
  for (const r of records) {
    if (r.kind !== 'voucher') continue;
    const info = voucherInfo(books, r.data as Voucher);
    if (!info.date || info.date < from || info.date > to) continue;
    out.push({ ...r, info });
  }
  out.sort(
    (a, b) =>
      a.info.date.localeCompare(b.info.date) ||
      a.info.type.localeCompare(b.info.type) ||
      a.info.number.localeCompare(b.info.number, undefined, { numeric: true }),
  );
  return out;
}

/** Rows of the Master Edit Log grouped by kind (TallyPrime's List of Masters order). */
export function masterLogSections(
  records: readonly LoggedRecord[],
): { kind: Kind; label: string; items: (LoggedRecord & { name: string })[] }[] {
  const byKind = new Map<Kind, (LoggedRecord & { name: string })[]>();
  for (const r of records) {
    if (r.kind === 'voucher') continue;
    const list = byKind.get(r.kind) ?? [];
    list.push({ ...r, name: masterName(r.data) });
    byKind.set(r.kind, list);
  }
  const order = [...MASTER_SECTIONS, ...[...byKind.keys()].filter((k) => !MASTER_SECTIONS.includes(k))];
  const out: { kind: Kind; label: string; items: (LoggedRecord & { name: string })[] }[] = [];
  for (const kind of order) {
    const items = byKind.get(kind);
    if (!items?.length) continue;
    items.sort((a, b) => a.name.localeCompare(b.name));
    out.push({ kind, label: KIND_ONE[kind] ?? kind, items });
  }
  return out;
}

/* ------------------------------------------------- read-only master fields */

const LABELS: Record<string, string> = {
  name: 'Name',
  alias: '(alias)',
  parentId: 'Under',
  groupId: 'Under',
  stockGroupId: 'Under',
  categoryId: 'Category',
  stockCategoryId: 'Category',
  unitId: 'Units',
  altUnitId: 'Alternate Units',
  godownId: 'Godown',
  costCategoryId: 'Category',
  openingBalance: 'Opening Balance',
  billWise: 'Maintain balances bill-by-bill',
  creditPeriodDays: 'Default credit period',
  inventoryAffected: 'Inventory values are affected',
  costCentresApplicable: 'Cost centres are applicable',
  interestApplicable: 'Activate interest calculation',
  mailingName: 'Mailing Name',
  gstin: 'GSTIN/UIN',
  pan: 'PAN/IT No.',
  gstRegistrationType: 'Registration type',
  hsn: 'HSN/SAC',
  gstRate: 'GST Rate (%)',
  taxType: 'Type of duty/tax',
  gstDutyHead: 'Tax type',
  taxRate: 'Percentage of calculation',
  isSubLedger: 'Group behaves like a sub-ledger',
  nettBalances: 'Nett Debit/Credit Balances for Reporting',
  usedForCalculation: 'Used for calculation',
  affectsGrossProfit: 'Does it affect Gross Profits',
  nature: 'Nature of Group',
  numbering: 'Method of voucher numbering',
  base: 'Select type of voucher',
  symbol: 'Symbol',
  formalName: 'Formal name',
  decimals: 'Number of decimal places',
  features: 'Company Features',
  config: 'Configuration',
  fyStart: 'Financial year beginning from',
  booksFrom: 'Books beginning from',
  currencySymbol: 'Base currency symbol',
  currencyName: 'Base currency name',
  currencyFormal: 'Formal name',
  phone: 'Telephone',
  email: 'E-mail',
};

/** F11 / F12 option labels (fields inside Company Features / Configuration). */
const NESTED_LABELS: Record<string, Record<string, string>> = {
  features: {
    inventory: 'Maintain Inventory',
    integrateInventory: 'Integrate Accounts with Inventory',
    billWise: 'Enable Bill-wise entry',
    costCentres: 'Enable Cost Centres',
    interest: 'Enable Interest Calculation',
    multipleGodowns: 'Enable multiple Godowns',
    batches: 'Enable Batches',
    orders: 'Enable Order Processing',
    discountColumn: 'Use Discount column in invoices',
    gst: 'Enable GST',
    multiCurrency: 'Enable multiple Currencies',
    payroll: 'Maintain Payroll',
    budgets: 'Enable Budgets and Scenarios',
    priceLevels: 'Enable multiple Price Levels',
    editLog: 'Enable Edit Log',
    companiesAct: 'Company under the Companies Act',
  },
  config: {
    singleEntryMode: 'Single Entry mode for Payment, Receipt and Contra',
    useDrCr: 'Use Cr/Dr instead of To/By',
    narrationPerLine: 'Narration for each ledger',
    warnNegativeCash: 'Warn on negative Cash balance',
    showInventoryDetails: 'Show inventory details',
    verticalStatements: 'Vertical Balance Sheet and P&L',
  },
};

/** "openingBalance" → "Opening balance"; `parent` gives the F11/F12 labels of nested options. */
export function fieldLabel(key: string, parent?: string): string {
  const nested = parent ? NESTED_LABELS[parent]?.[key] : undefined;
  if (nested) return nested;
  if (LABELS[key]) return LABELS[key]!;
  const words = key
    .replace(/(.)Ids?$/, '$1')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b(gst|hsn|sac|pan|tds|tcs|uqc|ifsc|irn|pf|esi|mrp)\b/g, (m) => m.toUpperCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const MONEY = /balance|amount|rate|value|price|limit|threshold|cost/i;

/** Readable text of one field value (ids resolved to names through `nameOf`). */
export function fieldText(key: string, value: unknown, nameOf: (id: string) => string | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (key === 'openingBalance') return formatDrCr(value);
    return MONEY.test(key) ? formatAmount(value) : String(value);
  }
  if (typeof value === 'string') {
    if (/Id$/.test(key)) return nameOf(value) ?? value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
    return value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return '';
    if (value.every((v) => typeof v !== 'object' || v === null))
      return value
        .map((v) => (typeof v === 'string' && /Ids?$/.test(key) ? (nameOf(v) ?? v) : String(v)))
        .join(', ');
    return `${value.length} entr${value.length === 1 ? 'y' : 'ies'}`;
  }
  if (typeof value === 'object') return nestedText(key, value as Record<string, unknown>, nameOf);
  return String(value);
}

/** "Label: value; …" of an object field — only the `keys` given (all by default). */
function nestedText(
  key: string,
  value: Record<string, unknown>,
  nameOf: (id: string) => string | undefined,
  keys?: ReadonlySet<string>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (keys && !keys.has(k)) continue;
    const t = fieldText(k, v, nameOf);
    if (t || keys) parts.push(`${fieldLabel(k, key)}: ${t || '(blank)'}`);
  }
  return parts.join('; ');
}

/**
 * Compare view: the current value of a changed field. For an object field (Company Features,
 * Configuration, party details …) only its sub-fields that changed are named.
 */
export function changedText(
  key: string,
  version: unknown,
  current: unknown,
  nameOf: (id: string) => string | undefined,
): string {
  const plain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  if (plain(version) && plain(current)) {
    const keys = new Set<string>();
    for (const k of new Set([...Object.keys(version), ...Object.keys(current)])) {
      if (JSON.stringify(version[k] ?? null) !== JSON.stringify(current[k] ?? null)) keys.add(k);
    }
    // keys only in the version (removed since) are shown as blank
    const merged: Record<string, unknown> = {};
    for (const k of keys) merged[k] = current[k];
    return nestedText(key, merged, nameOf, keys);
  }
  return fieldText(key, current, nameOf);
}

/** Fields shown for a master version (bookkeeping and Tally XML origin left out). */
export function masterFields(data: unknown): string[] {
  const d = (data ?? {}) as Record<string, unknown>;
  const skip = new Set(['tally', 'tallySource', 'reserved', 'order', 'alteredAt', 'createdAt', 'createdBy']);
  const keys = Object.keys(d).filter((k) => !skip.has(k));
  // Name and alias first, like every TallyPrime master form.
  const first = ['name', 'alias'].filter((k) => keys.includes(k));
  return [...first, ...keys.filter((k) => !first.includes(k))];
}
