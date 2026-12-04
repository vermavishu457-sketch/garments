/**
 * Pure helpers of the "tools" area: Related Reports (Ctrl+O), Voucher No. Details
 * (Ctrl+Alt+U), Rewrite Data checks (Ctrl+Alt+R) and the language list (Ctrl+K / Ctrl+W).
 */
import type { Books } from '@/lib/tally/engine/books';
import { numericPartOf } from '@/lib/tally/engine/books';
import type { GotoEntry, ScreenEntry } from '../../core/screens';

/* ------------------------------------------------------------ languages */

/** TallyPrime's display / data-entry languages. Only English is built into this app. */
export const LANGUAGES: { code: string; name: string; native: string }[] = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
];

export const LANGUAGE_AVAILABLE = 'Available';
export const LANGUAGE_UNAVAILABLE = 'Not available in this version';

export function languageEntries(): GotoEntry[] {
  return LANGUAGES.map((l) => ({
    label: l.code === 'en' ? 'English (Current)' : `${l.name} (${l.native})`,
    group: l.code === 'en' ? LANGUAGE_AVAILABLE : LANGUAGE_UNAVAILABLE,
    screen: `language:${l.code}`,
    keywords: `${l.name} ${l.native}`,
  }));
}

/* ------------------------------------------------------- related reports */

export interface RelatedContext {
  ledgerId?: string | null;
  stockItemId?: string | null;
  groupId?: string | null;
}

const COMMON = 'Common Reports';

/** Ledger / item / group a screen is about (from its params), if any. */
export function contextOf(entry: ScreenEntry): RelatedContext {
  const p = entry.params as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const ctx: RelatedContext = {};
  if (entry.screen === 'ledger.alter' || entry.screen === 'ledger.display') ctx.ledgerId = str(p.id);
  else if (entry.screen === 'stockItem.alter' || entry.screen === 'stockItem.display')
    ctx.stockItemId = str(p.id);
  else if (entry.screen === 'group.alter' || entry.screen === 'group.display') ctx.groupId = str(p.id);
  ctx.ledgerId ??= str(p.ledgerId);
  ctx.stockItemId ??= str(p.stockItemId) ?? str(p.itemId);
  ctx.groupId ??= str(p.groupId);
  return ctx;
}

/**
 * Related Reports (Ctrl+O) for the current screen: the reports of the ledger / stock item /
 * group it shows (or the master named in the current field), then reports related to the
 * report itself, then the common reports. Only screens that exist are offered.
 */
export function relatedReports(
  books: Books,
  entry: ScreenEntry,
  ctx: RelatedContext,
  exists: (screen: string) => boolean,
): GotoEntry[] {
  const out: GotoEntry[] = [];
  const add = (label: string, group: string, screen: string, params?: Record<string, unknown>) => {
    if (!exists(screen)) return;
    if (screen === entry.screen && sameParams(params ?? {}, entry.params)) return;
    if (out.some((e) => e.screen === screen && sameParams(e.params ?? {}, params ?? {}))) return;
    out.push({ label, group, screen, params });
  };

  const ledger = ctx.ledgerId ? books.ledgers.get(ctx.ledgerId) : undefined;
  if (ledger) {
    const g = `Ledger: ${ledger.data.name}`;
    const id = ledger.id;
    add('Ledger Vouchers', g, 'report.ledger-vouchers', { ledgerId: id });
    add('Ledger Monthly Summary', g, 'report.ledger-monthly', { ledgerId: id });
    if (ledger.data.billWise)
      add('Ledger Outstandings', g, 'report.outstanding', { kind: 'ledger', ledgerId: id });
    if (
      books.isUnder(ledger.data.groupId, 'Bank Accounts') ||
      books.isUnder(ledger.data.groupId, 'Bank OD A/c')
    )
      add('Bank Reconciliation', g, 'utility.brs', { ledgerId: id });
    if (ledger.data.costCentresApplicable)
      add('Cost Centre Break-up', g, 'report.cost-centres', { view: 'ledger', ledgerId: id });
    if (ledger.data.interestApplicable)
      add('Interest Calculation', g, 'report.interest', { view: 'ledger', ledgerId: id });
    add('Group Summary', g, 'report.group-summary', { groupId: ledger.data.groupId });
    add('Ledger Alteration', g, 'ledger.alter', { id });
  }

  const item = ctx.stockItemId ? books.stockItems.get(ctx.stockItemId) : undefined;
  if (item) {
    const g = `Stock Item: ${item.data.name}`;
    const id = item.id;
    add('Stock Item Monthly Summary', g, 'report.stock-item', { stockItemId: id });
    add('Stock Item Vouchers', g, 'report.stock-vouchers', { stockItemId: id });
    add('Stock Query', g, 'report.stock-query', { itemId: id });
    add('Movement Analysis', g, 'report.movement-analysis', { stockItemId: id });
    if (item.data.batchWise) add('Batch Summary', g, 'report.batch-summary', { stockItemId: id });
    add('Ageing Analysis', g, 'report.ageing-analysis', { stockItemId: id });
    if (item.data.bom?.components.length) add('Bill of Materials', g, 'stockItem.bom', { stockItemId: id });
    add('Stock Item Alteration', g, 'stockItem.alter', { id });
  }

  const group = ctx.groupId ? books.groups.get(ctx.groupId) : undefined;
  if (group) {
    const g = `Group: ${group.data.name}`;
    add('Group Summary', g, 'report.group-summary', { groupId: group.id });
    add('Group Vouchers', g, 'report.group-vouchers', { groupId: group.id });
    add('Group Monthly Summary', g, 'report.ledger-monthly', { groupId: group.id });
    add('Group Outstandings', g, 'report.outstanding', { kind: 'group', groupId: group.id });
  }

  const own = 'Related to this Report';
  for (const [label, screen, params] of REPORT_FAMILY[entry.screen] ?? []) add(label, own, screen, params);

  for (const [label, screen, params] of COMMON_REPORTS) add(label, COMMON, screen, params);
  return out;
}

type Link = [label: string, screen: string, params?: Record<string, unknown>];

const FINANCIAL: Link[] = [
  ['Balance Sheet', 'report.balance-sheet'],
  ['Profit & Loss A/c', 'report.profit-loss'],
  ['Trial Balance', 'report.trial-balance'],
  ['Ratio Analysis', 'report.ratio'],
  ['Cash Flow', 'report.cash-flow'],
  ['Funds Flow', 'report.funds-flow'],
];

const REPORT_FAMILY: Record<string, Link[]> = {
  'report.balance-sheet': FINANCIAL,
  'report.profit-loss': FINANCIAL,
  'report.trial-balance': [
    ...FINANCIAL,
    ['Group Summary', 'report.pick-group', { next: 'report.group-summary' }],
  ],
  'report.group-summary': FINANCIAL,
  'report.ratio': FINANCIAL,
  'report.daybook': [
    ['Cash/Bank Book(s)', 'report.cash-bank'],
    ['Statistics', 'report.statistics'],
    ['Exception Reports', 'report.exceptions'],
    ['Post-Dated Vouchers', 'utility.post-dated'],
  ],
  'report.stock-summary': [
    ['Godown Summary', 'report.godown-summary'],
    ['Stock Category Summary', 'report.stock-category-summary'],
    ['Movement Analysis', 'report.movement-analysis'],
    ['Reorder Status', 'report.reorder-status'],
    ['Negative Stock', 'report.negative-stock'],
    ['Stock Ageing Analysis', 'report.ageing-analysis'],
    ['Batch Summary', 'report.batch-summary'],
  ],
  'report.gstr1': [
    ['GSTR-3B', 'report.gstr3b'],
    ['GSTR-2A', 'report.gstr2a'],
    ['GSTR-2B', 'report.gstr2b'],
    ['HSN/SAC Summary', 'report.gst-hsn', { direction: 'outward' }],
  ],
  'report.gstr3b': [
    ['GSTR-1', 'report.gstr1'],
    ['GSTR-2A', 'report.gstr2a'],
    ['GSTR-2B', 'report.gstr2b'],
    ['GSTR-9', 'report.gstr9'],
  ],
  'report.outstanding': [
    ['Bills Receivable', 'report.outstanding', { kind: 'receivables' }],
    ['Bills Payable', 'report.outstanding', { kind: 'payables' }],
    ['Ageing Analysis', 'report.outstanding-ageing'],
    ['Bills Pending', 'report.bills-pending'],
  ],
};

const COMMON_REPORTS: Link[] = [
  ['Balance Sheet', 'report.balance-sheet'],
  ['Profit & Loss A/c', 'report.profit-loss'],
  ['Trial Balance', 'report.trial-balance'],
  ['Day Book', 'report.daybook'],
  ['Stock Summary', 'report.stock-summary'],
  ['Cash/Bank Book(s)', 'report.cash-bank'],
];

function sameParams(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/* ---------------------------------------------------- voucher no. details */

export interface VoucherNumberDetails {
  numbering: 'automatic' | 'manual' | 'none';
  count: number;
  /** Highest numeric part used (0 when none). */
  lastNumber: number;
  lastLabel: string;
  next: string;
  /** Unused numbers between the starting number and the highest one (formatted with prefix/suffix). */
  unused: string[];
  /** Unused numbers beyond the list cap. */
  moreUnused: number;
  /** Numbers used by more than one voucher. */
  duplicates: { number: string; count: number }[];
}

const UNUSED_CAP = 1000;

export function voucherNumberDetails(books: Books, voucherTypeId: string): VoucherNumberDetails {
  const vt = books.voucherTypes.get(voucherTypeId);
  const prefix = vt?.data.prefix ?? '';
  const suffix = vt?.data.suffix ?? '';
  const width = vt?.data.numberWidth ?? 0;
  const start = vt?.data.startingNumber ?? 1;
  const used = new Set<number>();
  const byNumber = new Map<string, number>();
  let count = 0;
  let max = 0;
  let lastLabel = '';
  for (const v of books.vouchers) {
    if (v.data.voucherTypeId !== voucherTypeId) continue;
    count++;
    const num = (v.data.number ?? '').trim();
    if (num) byNumber.set(num, (byNumber.get(num) ?? 0) + 1);
    const n = numericPartOf(num, prefix, suffix);
    if (Number.isFinite(n) && n > 0) {
      used.add(n);
      if (n >= max) {
        max = n;
        lastLabel = num;
      }
    }
  }
  const format = (n: number) => `${prefix}${String(n).padStart(width, '0')}${suffix}`;
  const unused: string[] = [];
  let moreUnused = 0;
  for (let n = Math.max(1, start); n < max; n++) {
    if (used.has(n)) continue;
    if (unused.length < UNUSED_CAP) unused.push(format(n));
    else moreUnused++;
  }
  const duplicates = [...byNumber.entries()]
    .filter(([, c]) => c > 1)
    .map(([number, c]) => ({ number, count: c }))
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  return {
    numbering: vt?.data.numbering ?? 'automatic',
    count,
    lastNumber: max,
    lastLabel,
    next: books.nextVoucherNumber(voucherTypeId),
    unused,
    moreUnused,
    duplicates,
  };
}

/* --------------------------------------------------------- rewrite data */

export interface RewriteIssue {
  kind: string;
  name: string;
  problem: string;
}

/**
 * Integrity checks run by Rewrite Data (Ctrl+Alt+R): references to masters that no longer
 * exist and vouchers whose debits and credits differ. Read-only — it reports, it does not
 * change records.
 */
export function integrityIssues(books: Books): RewriteIssue[] {
  const issues: RewriteIssue[] = [];
  for (const g of books.groups.values())
    if (g.data.parentId && !books.groups.has(g.data.parentId))
      issues.push({ kind: 'Group', name: g.data.name, problem: 'Parent group is missing' });
  for (const l of books.ledgers.values())
    if (l.data.special !== 'profit-loss' && (!l.data.groupId || !books.groups.has(l.data.groupId)))
      issues.push({ kind: 'Ledger', name: l.data.name, problem: 'Group is missing' });
  for (const s of books.stockItems.values()) {
    if (s.data.groupId && !books.stockGroups.has(s.data.groupId))
      issues.push({ kind: 'Stock Item', name: s.data.name, problem: 'Stock group is missing' });
    if (s.data.unitId && !books.units.has(s.data.unitId))
      issues.push({ kind: 'Stock Item', name: s.data.name, problem: 'Unit is missing' });
  }
  for (const v of books.vouchers) {
    const label = `${books.voucherTypeName(v)} No. ${v.data.number || '—'} (${v.data.date})`;
    if (!books.voucherTypes.has(v.data.voucherTypeId))
      issues.push({ kind: 'Voucher', name: label, problem: 'Voucher type is missing' });
    for (const e of v.data.ledgerEntries)
      if (e.ledgerId && !books.ledgers.has(e.ledgerId)) {
        issues.push({ kind: 'Voucher', name: label, problem: 'A ledger in it is missing' });
        break;
      }
    for (const e of v.data.inventoryEntries)
      if (e.stockItemId && !books.stockItems.has(e.stockItemId)) {
        issues.push({ kind: 'Voucher', name: label, problem: 'A stock item in it is missing' });
        break;
      }
    if (!v.data.isCancelled && books.postsToAccounts(v)) {
      const t = books.voucherTotals(v);
      if (Math.abs(t.debit - t.credit) > 0.009)
        issues.push({ kind: 'Voucher', name: label, problem: 'Debit and credit totals differ' });
    }
  }
  return issues;
}
