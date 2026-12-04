/**
 * Accounting masters — pure helpers (no React): names, duplicate checks,
 * "can this master be deleted?", ledger field profiles by group, defaults and
 * the Chart of Accounts tree. Unit-tested in tests/unit/tally-masters-*.test.ts.
 */
import type { Books } from '@/lib/tally/engine/books';
import type { TallyStore } from '@/lib/tally/store/store';
import type {
  Budget,
  CompanyFeatures,
  CostCategory,
  CostCentre,
  Currency,
  Group,
  GroupNature,
  KindData,
  Ledger,
  Scenario,
  TallyRecord,
  VoucherBase,
  VoucherType,
} from '@/lib/tally/types';

export type AccountingMasterKind =
  'group' | 'ledger' | 'voucherType' | 'currency' | 'costCategory' | 'costCentre' | 'budget' | 'scenario';

export const ACCOUNTING_MASTER_KINDS: readonly AccountingMasterKind[] = [
  'group',
  'ledger',
  'voucherType',
  'currency',
  'costCategory',
  'costCentre',
  'budget',
  'scenario',
];

export function isAccountingMasterKind(kind: string): kind is AccountingMasterKind {
  return (ACCOUNTING_MASTER_KINDS as readonly string[]).includes(kind);
}

export const KIND_LABEL: Record<AccountingMasterKind, { one: string; many: string }> = {
  group: { one: 'Group', many: 'Groups' },
  ledger: { one: 'Ledger', many: 'Ledgers' },
  voucherType: { one: 'Voucher Type', many: 'Voucher Types' },
  currency: { one: 'Currency', many: 'Currencies' },
  costCategory: { one: 'Cost Category', many: 'Cost Categories' },
  costCentre: { one: 'Cost Centre', many: 'Cost Centres' },
  budget: { one: 'Budget', many: 'Budgets' },
  scenario: { one: 'Scenario', many: 'Scenarios' },
};

/* ------------------------------------------------------------------ names */

/** Display name of a master (currencies are known by their symbol). */
export function nameOf(kind: AccountingMasterKind, data: unknown): string {
  const d = data as { name?: string; symbol?: string };
  return (kind === 'currency' ? d.symbol : d.name) ?? '';
}

/** Second name of a master: alias, or a currency's formal name. */
export function aliasOf(kind: AccountingMasterKind, data: unknown): string {
  const d = data as { alias?: string; formalName?: string };
  return (kind === 'currency' ? d.formalName : d.alias) ?? '';
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Another record of the same kind already using `name` as its name or alias
 * (case-insensitive). `selfId` is excluded (alteration).
 */
export function findDuplicate<K extends AccountingMasterKind>(
  kind: K,
  records: readonly TallyRecord<K>[],
  name: string,
  selfId?: string | null,
): TallyRecord<K> | undefined {
  const n = norm(name);
  if (!n) return undefined;
  return records.find(
    (r) =>
      r.id !== selfId &&
      !r.deleted &&
      (norm(nameOf(kind, r.data)) === n || norm(aliasOf(kind, r.data)) === n),
  );
}

/** Tally-style duplicate message, or null when the name is free. */
export function duplicateMessage<K extends AccountingMasterKind>(
  kind: K,
  records: readonly TallyRecord<K>[],
  name: string,
  selfId?: string | null,
): string | null {
  const dup = findDuplicate(kind, records, name, selfId);
  if (!dup) return null;
  const label = KIND_LABEL[kind].one;
  const asAlias = norm(aliasOf(kind, dup.data)) === norm(name) && norm(nameOf(kind, dup.data)) !== norm(name);
  return asAlias
    ? `Duplicate entry: "${name.trim()}" is already the ${kind === 'currency' ? 'formal name' : 'alias'} of ${label} "${nameOf(kind, dup.data)}"`
    : `Duplicate entry: ${label} "${nameOf(kind, dup.data)}" already exists`;
}

/* ---------------------------------------------------------------- delete */

function isReserved(kind: AccountingMasterKind, data: unknown): boolean {
  const d = data as { reserved?: boolean; special?: string };
  if (d.reserved) return true;
  return kind === 'ledger' && d.special === 'profit-loss';
}

/**
 * Why a master can't be deleted (Tally's message), or null when it can.
 * Scans the company's records on demand — call it on Alt+D, not per render.
 */
export function deleteBlocker(
  store: Pick<TallyStore, 'get' | 'list'>,
  companyId: string,
  kind: AccountingMasterKind,
  id: string,
): string | null {
  const rec = store.get(id);
  if (!rec) return 'This master no longer exists.';
  const name = nameOf(kind, rec.data);
  const label = KIND_LABEL[kind].one;
  if (isReserved(kind, rec.data)) return `Cannot delete! "${name}" is a predefined ${label.toLowerCase()}.`;

  switch (kind) {
    case 'group': {
      const subGroups = store.list(companyId, 'group').filter((g) => g.data.parentId === id).length;
      if (subGroups) return `Cannot delete! Group "${name}" has ${subGroups} sub-group(s) under it.`;
      const ledgers = store.list(companyId, 'ledger').filter((l) => l.data.groupId === id).length;
      if (ledgers) return `Cannot delete! Group "${name}" has ${ledgers} ledger(s) under it.`;
      return null;
    }
    case 'ledger': {
      let count = 0;
      for (const v of store.list(companyId, 'voucher')) {
        const d = v.data;
        if (
          d.partyLedgerId === id ||
          d.ledgerEntries.some((e) => e.ledgerId === id) ||
          d.inventoryEntries.some((e) => e.ledgerId === id)
        )
          count++;
      }
      if (count) return `Cannot delete! Ledger "${name}" is used in ${count} voucher(s).`;
      const vt = store.list(companyId, 'voucherType').find((t) => t.data.defaultLedgerId === id);
      if (vt)
        return `Cannot delete! Ledger "${name}" is the default ledger of voucher type "${vt.data.name}".`;
      return null;
    }
    case 'voucherType': {
      let count = 0;
      for (const v of store.list(companyId, 'voucher')) if (v.data.voucherTypeId === id) count++;
      if (count) return `Cannot delete! Voucher type "${name}" has ${count} voucher(s).`;
      return null;
    }
    case 'costCategory': {
      const n = store.list(companyId, 'costCentre').filter((c) => c.data.categoryId === id).length;
      if (n) return `Cannot delete! Cost category "${name}" has ${n} cost centre(s).`;
      return null;
    }
    case 'costCentre': {
      const children = store.list(companyId, 'costCentre').filter((c) => c.data.parentId === id).length;
      if (children) return `Cannot delete! Cost centre "${name}" has ${children} cost centre(s) under it.`;
      let count = 0;
      for (const v of store.list(companyId, 'voucher')) {
        if (v.data.ledgerEntries.some((e) => e.costAllocations?.some((c) => c.costCentreId === id))) count++;
      }
      if (count) return `Cannot delete! Cost centre "${name}" is used in ${count} voucher(s).`;
      return null;
    }
    case 'budget': {
      const n = store.list(companyId, 'budget').filter((b) => b.data.parentId === id).length;
      if (n) return `Cannot delete! Budget "${name}" has ${n} budget(s) under it.`;
      return null;
    }
    case 'currency':
    case 'scenario':
      return null;
  }
}

/* --------------------------------------------------------- ledger profile */

/** Which blocks of the ledger form apply for a group (TallyPrime shows fields by group). */
export interface LedgerProfile {
  /** Sundry Debtors / Sundry Creditors. */
  party: boolean;
  /** Bank Accounts / Bank OD A/c. */
  bank: boolean;
  /** Duties & Taxes. */
  duties: boolean;
  /** Sales Accounts / Purchase Accounts. */
  salesPurchase: boolean;
  /** Income or expense nature (P&L ledger: no opening balance). */
  revenue: boolean;
  cash: boolean;
  stock: boolean;
  /** Profit & Loss A/c (primary, reserved). */
  profitLoss: boolean;
  /** Right column: Mailing / Banking / Tax registration details. */
  mailing: boolean;
  /** "Type of Ledger" (Not Applicable / Discount / Invoice Rounding). */
  typeOfLedger: boolean;
  nature: GroupNature | undefined;
}

export function ledgerProfile(
  books: Books,
  groupId: string | null,
  special?: Ledger['special'],
): LedgerProfile {
  const profitLoss = special === 'profit-loss';
  const nature = books.natureOf(groupId);
  const under = (name: string) => Boolean(groupId) && books.isUnder(groupId, name);
  const party = under('Sundry Debtors') || under('Sundry Creditors');
  const bank = under('Bank Accounts') || under('Bank OD A/c');
  const duties = under('Duties & Taxes');
  const salesPurchase = under('Sales Accounts') || under('Purchase Accounts');
  const revenue = !profitLoss && (nature === 'income' || nature === 'expenses');
  const cash = under('Cash-in-Hand');
  const stock = under('Stock-in-Hand');
  return {
    party,
    bank,
    duties,
    salesPurchase,
    revenue,
    cash,
    stock,
    profitLoss,
    mailing: !profitLoss && !duties && !salesPurchase && !cash && !stock,
    typeOfLedger: revenue && !salesPurchase,
    nature,
  };
}

/** Side assumed for a plain opening balance: assets / expenses → Dr, else Cr. */
export function defaultSide(nature: GroupNature | undefined): 'Dr' | 'Cr' {
  return nature === 'assets' || nature === 'expenses' ? 'Dr' : 'Cr';
}

/** Drop fields that do not apply to the ledger's group (when Under changed). */
export function cleanLedger(data: Ledger, profile: LedgerProfile, features: CompanyFeatures): Ledger {
  const out: Ledger = { ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined };
  if (!profile.party || !features.billWise) {
    out.billWise = false;
  }
  if (!out.billWise) {
    out.creditPeriodDays = undefined;
    out.openingBills = undefined;
  }
  if (profile.revenue) {
    out.openingBalance = 0;
    out.openingBills = undefined;
  }
  out.openingBalance = Number.isFinite(out.openingBalance) ? out.openingBalance : 0;
  if (!profile.duties) {
    out.taxType = undefined;
    out.gstDutyHead = undefined;
    out.taxRate = undefined;
  } else {
    // Store what the form shows as defaults: the GST engine reads these fields.
    out.taxType = out.taxType ?? (features.gst ? 'gst' : 'others');
    out.taxRate = out.taxRate ?? 0;
    if (out.taxType === 'gst') out.gstDutyHead = out.gstDutyHead ?? 'IGST';
    else out.gstDutyHead = undefined;
  }
  if (!profile.revenue) {
    out.gstApplicable = undefined;
    out.hsn = undefined;
    out.gstRate = undefined;
    out.taxability = undefined;
  } else if (!out.gstApplicable) {
    out.hsn = undefined;
    out.gstRate = undefined;
    out.taxability = undefined;
  } else {
    out.taxability = out.taxability ?? 'taxable';
    if (out.taxability !== 'taxable') out.gstRate = undefined;
  }
  if (!profile.salesPurchase) out.inventoryAffected = false;
  if (!profile.typeOfLedger) out.ledgerKind = undefined;
  if (!profile.party) {
    out.gstRegistrationType = undefined;
    out.gstin = undefined;
  } else if (features.gst) {
    out.gstRegistrationType = out.gstRegistrationType ?? (out.gstin ? 'regular' : 'unregistered');
    if (['unregistered', 'consumer', 'overseas'].includes(out.gstRegistrationType)) out.gstin = undefined;
    else out.gstin = out.gstin?.trim().toUpperCase() || undefined;
  }
  if (!profile.mailing && !profile.bank) {
    out.mailingName = undefined;
    out.address = undefined;
    out.state = undefined;
    out.pincode = undefined;
  }
  if (out.bank && !Object.values(out.bank).some((v) => (v ?? '').toString().trim())) out.bank = undefined;
  if (profile.party && !out.mailingName?.trim()) out.mailingName = out.name;
  return out;
}

/** GSTIN format check (15 chars: 2-digit state code, PAN, entity, Z, checksum). */
export function gstinError(gstin: string): string | null {
  const v = gstin.trim().toUpperCase();
  if (!v) return null;
  if (v.length !== 15) return 'GSTIN/UIN must be 15 characters';
  if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(v)) return 'GSTIN/UIN is not valid';
  return null;
}

export function panError(pan: string): string | null {
  const v = pan.trim().toUpperCase();
  if (!v) return null;
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? null : 'PAN must be like ABCDE1234F';
}

/* ------------------------------------------------------- group helpers */

/** The group and every group below it (to keep "Under" from making a loop). */
export function groupDescendants(books: Books, groupId: string): Set<string> {
  return new Set(books.subtree(groupId));
}

/** Rows of the group tree: primary groups first (by name), children indented. */
export function groupTreeRows(books: Books): { id: string; level: number }[] {
  const out: { id: string; level: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, level: number) => {
    for (const id of books.groupChildren.get(parent) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, level });
      walk(id, level + 1);
    }
  };
  walk('', 0);
  // Orphans (parent missing / deleted) still get listed at the top level.
  for (const id of books.groups.keys()) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push({ id, level: 0 });
      walk(id, 1);
    }
  }
  return out;
}

/* -------------------------------------------------------------- defaults */

export function defaultGroup(books: Books | null, parentId: string | null): Group {
  const parent = parentId && books ? books.groups.get(parentId) : undefined;
  return {
    name: '',
    alias: '',
    parentId: parent ? parent.id : null,
    nature: parent ? (books!.natureOf(parent.id) ?? 'assets') : 'assets',
    affectsGrossProfit: false,
    isSubLedger: false,
    nettBalances: false,
    usedForCalculation: false,
    purchaseAllocation: 'not-applicable',
  };
}

export function defaultLedger(books: Books | null, groupId: string | null): Ledger {
  const features = books?.data.features;
  const profile = books && groupId ? ledgerProfile(books, groupId) : null;
  return {
    name: '',
    alias: '',
    groupId,
    openingBalance: 0,
    billWise: Boolean(profile?.party && features?.billWise),
    inventoryAffected: Boolean(profile?.salesPurchase && features?.inventory),
    costCentresApplicable: false,
    country: 'India',
    state: books?.data.state || undefined,
  };
}

export const VOUCHER_BASES: readonly VoucherBase[] = [
  'Attendance',
  'Contra',
  'Credit Note',
  'Debit Note',
  'Delivery Note',
  'Job Work In Order',
  'Job Work Out Order',
  'Journal',
  'Manufacturing Journal',
  'Material In',
  'Material Out',
  'Memorandum',
  'Payment',
  'Payroll',
  'Physical Stock',
  'Purchase',
  'Purchase Order',
  'Receipt',
  'Receipt Note',
  'Rejections In',
  'Rejections Out',
  'Reversing Journal',
  'Sales',
  'Sales Order',
  'Stock Journal',
];

/** Bases whose invoices can carry a default sales/purchase ledger. */
export function invoiceLedgerGroup(base: VoucherBase): 'Sales Accounts' | 'Purchase Accounts' | null {
  if (base === 'Sales' || base === 'Credit Note') return 'Sales Accounts';
  if (base === 'Purchase' || base === 'Debit Note') return 'Purchase Accounts';
  return null;
}

/** "Sales Export" → "Sale Expo"-ish: first word up to 5 chars + initials. */
export function abbreviate(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0]!.slice(0, 5);
  return `${words[0]!.slice(0, 4)} ${words
    .slice(1)
    .map((w) => w.slice(0, 3))
    .join(' ')}`.slice(0, 12);
}

export function defaultVoucherType(base: VoucherBase = 'Journal'): VoucherType {
  return {
    name: '',
    alias: '',
    base,
    abbreviation: '',
    isActive: true,
    numbering: 'automatic',
    prefix: '',
    suffix: '',
    startingNumber: 1,
    numberWidth: 0,
    preventDuplicates: false,
    useEffectiveDates: false,
    allowZeroValued: false,
    isOptionalByDefault: base === 'Memorandum',
    commonNarration: true,
    allowNarration: true,
    printAfterSave: false,
  };
}

/** Example of the next number with prefix / width / suffix ("INV/0001/26"). */
export function numberPreview(
  vt: Pick<VoucherType, 'prefix' | 'suffix' | 'startingNumber' | 'numberWidth'>,
): string {
  const n = String(Math.max(0, Math.trunc(vt.startingNumber || 1))).padStart(vt.numberWidth ?? 0, '0');
  return `${vt.prefix ?? ''}${n}${vt.suffix ?? ''}`;
}

export function defaultCurrency(): Currency {
  return { symbol: '', formalName: '', decimals: 2, rate: undefined };
}

export function defaultCostCategory(): CostCategory {
  return { name: '', alias: '', allocateRevenue: true, allocateNonRevenue: false };
}

export function defaultCostCentre(categoryId: string): CostCentre {
  return { name: '', alias: '', categoryId, parentId: null };
}

export function defaultBudget(from: string, to: string): Budget {
  return { name: '', parentId: null, from, to, lines: [] };
}

export function defaultScenario(): Scenario {
  return { name: '', includeActuals: true, include: [], exclude: [] };
}

/** Totals for the "Total Opening Balance" box: Σ Dr, Σ Cr and the difference (+Dr). */
export function openingTotals(
  books: Books,
  override?: { ledgerId: string | null; amount: number },
): { dr: number; cr: number; diff: number } {
  let dr = 0;
  let cr = 0;
  for (const id of books.ledgers.keys()) {
    if (override && id === override.ledgerId) continue;
    const v = books.ledgerMasterOpening(id);
    if (v > 0) dr += v;
    else cr -= v;
  }
  if (books.data.features.integrateInventory) dr += books.openingStockMaster();
  if (override) {
    if (override.amount > 0) dr += override.amount;
    else cr -= override.amount;
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { dr: r(dr), cr: r(cr), diff: r(dr - cr) };
}

export type MasterData<K extends AccountingMasterKind> = KindData[K];
