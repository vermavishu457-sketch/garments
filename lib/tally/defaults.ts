/**
 * Predefined masters every new company starts with (same set as TallyPrime):
 * 28 groups (15 primary + 13 sub-groups), "Cash" and "Profit & Loss A/c"
 * ledgers, the standard voucher types, the "Main Location" godown and the
 * "Primary Cost Category".
 */
import type {
  Company,
  CompanyConfig,
  CompanyFeatures,
  Group,
  GroupNature,
  KindData,
  Kind,
  TallyRecord,
  VoucherBase,
  VoucherType,
} from './types';
import { newId } from './ids';

export const DEFAULT_FEATURES: CompanyFeatures = {
  inventory: true,
  integrateInventory: true,
  billWise: true,
  costCentres: false,
  interest: false,
  multipleGodowns: true,
  batches: false,
  orders: true,
  discountColumn: false,
  gst: true,
  multiCurrency: false,
  payroll: false,
  budgets: false,
};

export const DEFAULT_CONFIG: CompanyConfig = {
  singleEntryMode: true,
  useDrCr: false,
  narrationPerLine: false,
  warnNegativeCash: true,
  showInventoryDetails: true,
  verticalStatements: false,
};

type GroupSeed = {
  key: string;
  name: string;
  parent: string | null;
  nature: GroupNature;
  gp?: boolean;
  subLedger?: boolean;
  calc?: boolean;
};

/** The 28 predefined groups. `key` is stable so code can find them (e.g. "sundry-debtors"). */
export const GROUP_SEEDS: GroupSeed[] = [
  // ---- 15 primary groups
  { key: 'branch-divisions', name: 'Branch / Divisions', parent: null, nature: 'liabilities' },
  { key: 'capital-account', name: 'Capital Account', parent: null, nature: 'liabilities' },
  { key: 'current-assets', name: 'Current Assets', parent: null, nature: 'assets' },
  { key: 'current-liabilities', name: 'Current Liabilities', parent: null, nature: 'liabilities' },
  { key: 'direct-expenses', name: 'Direct Expenses', parent: null, nature: 'expenses', gp: true },
  { key: 'direct-incomes', name: 'Direct Incomes', parent: null, nature: 'income', gp: true },
  { key: 'fixed-assets', name: 'Fixed Assets', parent: null, nature: 'assets' },
  { key: 'indirect-expenses', name: 'Indirect Expenses', parent: null, nature: 'expenses' },
  { key: 'indirect-incomes', name: 'Indirect Incomes', parent: null, nature: 'income' },
  { key: 'investments', name: 'Investments', parent: null, nature: 'assets' },
  { key: 'loans-liability', name: 'Loans (Liability)', parent: null, nature: 'liabilities' },
  { key: 'misc-expenses', name: 'Misc. Expenses (ASSET)', parent: null, nature: 'assets' },
  { key: 'purchase-accounts', name: 'Purchase Accounts', parent: null, nature: 'expenses', gp: true },
  { key: 'sales-accounts', name: 'Sales Accounts', parent: null, nature: 'income', gp: true },
  { key: 'suspense', name: 'Suspense A/c', parent: null, nature: 'liabilities' },
  // ---- 13 sub-groups
  { key: 'bank-accounts', name: 'Bank Accounts', parent: 'current-assets', nature: 'assets' },
  { key: 'bank-od', name: 'Bank OD A/c', parent: 'loans-liability', nature: 'liabilities' },
  { key: 'cash-in-hand', name: 'Cash-in-Hand', parent: 'current-assets', nature: 'assets' },
  { key: 'deposits', name: 'Deposits (Asset)', parent: 'current-assets', nature: 'assets' },
  {
    key: 'duties-taxes',
    name: 'Duties & Taxes',
    parent: 'current-liabilities',
    nature: 'liabilities',
    calc: true,
  },
  { key: 'loans-advances', name: 'Loans & Advances (Asset)', parent: 'current-assets', nature: 'assets' },
  { key: 'provisions', name: 'Provisions', parent: 'current-liabilities', nature: 'liabilities' },
  { key: 'reserves-surplus', name: 'Reserves & Surplus', parent: 'capital-account', nature: 'liabilities' },
  { key: 'secured-loans', name: 'Secured Loans', parent: 'loans-liability', nature: 'liabilities' },
  { key: 'stock-in-hand', name: 'Stock-in-Hand', parent: 'current-assets', nature: 'assets' },
  { key: 'sundry-creditors', name: 'Sundry Creditors', parent: 'current-liabilities', nature: 'liabilities' },
  { key: 'sundry-debtors', name: 'Sundry Debtors', parent: 'current-assets', nature: 'assets' },
  { key: 'unsecured-loans', name: 'Unsecured Loans', parent: 'loans-liability', nature: 'liabilities' },
];

/** Order of primary groups on the Balance Sheet / P&L (TallyPrime order). */
export const BALANCE_SHEET_LIABILITY_ORDER = [
  'Capital Account',
  'Loans (Liability)',
  'Current Liabilities',
  'Suspense A/c',
  'Branch / Divisions',
];
export const BALANCE_SHEET_ASSET_ORDER = [
  'Fixed Assets',
  'Investments',
  'Current Assets',
  'Misc. Expenses (ASSET)',
];

type VoucherTypeSeed = {
  name: VoucherBase;
  abbr: string;
  active?: boolean;
  numbering?: VoucherType['numbering'];
};

/** Predefined voucher types (TallyPrime list). */
export const VOUCHER_TYPE_SEEDS: VoucherTypeSeed[] = [
  { name: 'Attendance', abbr: 'Atndnce', active: false },
  { name: 'Contra', abbr: 'Ctra' },
  { name: 'Credit Note', abbr: 'C/Note' },
  { name: 'Debit Note', abbr: 'D/Note' },
  { name: 'Delivery Note', abbr: 'Dlv Note' },
  { name: 'Job Work In Order', abbr: 'JWI Ord', active: false },
  { name: 'Job Work Out Order', abbr: 'JWO Ord', active: false },
  { name: 'Journal', abbr: 'Jrnl' },
  { name: 'Material In', abbr: 'Mat In', active: false },
  { name: 'Material Out', abbr: 'Mat Out', active: false },
  { name: 'Memorandum', abbr: 'Memo' },
  { name: 'Payment', abbr: 'Pymt' },
  { name: 'Payroll', abbr: 'Pyrl', active: false },
  { name: 'Physical Stock', abbr: 'Phy Stk' },
  { name: 'Purchase', abbr: 'Purc' },
  { name: 'Purchase Order', abbr: 'Purc Ord' },
  { name: 'Receipt', abbr: 'Rcpt' },
  { name: 'Receipt Note', abbr: 'Rcpt Note' },
  { name: 'Rejections In', abbr: 'Rej In' },
  { name: 'Rejections Out', abbr: 'Rej Out' },
  { name: 'Reversing Journal', abbr: 'Rev Jrnl' },
  { name: 'Sales', abbr: 'Sale' },
  { name: 'Sales Order', abbr: 'Sales Ord' },
  { name: 'Stock Journal', abbr: 'Stk Jrnl' },
];

export function defaultCompany(input: Partial<Company> & { name: string; fyStart: string }): Company {
  return {
    name: input.name,
    mailingName: input.mailingName ?? input.name,
    address: input.address ?? '',
    state: input.state ?? '',
    country: input.country ?? 'India',
    pincode: input.pincode ?? '',
    phone: input.phone ?? '',
    mobile: input.mobile ?? '',
    email: input.email ?? '',
    website: input.website ?? '',
    fyStart: input.fyStart,
    booksFrom: input.booksFrom ?? input.fyStart,
    currencySymbol: input.currencySymbol ?? '₹',
    currencyName: input.currencyName ?? 'INR',
    currencyFormal: input.currencyFormal ?? 'INR',
    gstin: input.gstin ?? '',
    gstRegistrationType: input.gstRegistrationType ?? 'regular',
    pan: input.pan ?? '',
    currentDate: input.currentDate,
    features: { ...DEFAULT_FEATURES, ...input.features },
    config: { ...DEFAULT_CONFIG, ...input.config },
  };
}

function rec<K extends Kind>(companyId: string, kind: K, data: KindData[K], id = newId()): TallyRecord<K> {
  return { id, companyId, kind, data, deleted: false, updatedAt: new Date().toISOString() };
}

/**
 * All records for a brand-new company: the company itself plus every predefined master.
 * Returns them in dependency order (company → groups → ledgers → …).
 */
export function seedCompany(company: Company, companyId = newId()): TallyRecord[] {
  const out: TallyRecord[] = [rec(companyId, 'company', company, companyId)];

  const groupIds = new Map<string, string>();
  for (const seed of GROUP_SEEDS) groupIds.set(seed.key, newId());
  GROUP_SEEDS.forEach((seed, index) => {
    const group: Group = {
      name: seed.name,
      parentId: seed.parent ? groupIds.get(seed.parent)! : null,
      nature: seed.nature,
      affectsGrossProfit: Boolean(seed.gp),
      isSubLedger: Boolean(seed.subLedger),
      nettBalances: false,
      usedForCalculation: Boolean(seed.calc),
      reserved: true,
      order: index,
    };
    out.push(rec(companyId, 'group', group, groupIds.get(seed.key)!));
  });

  out.push(
    rec(companyId, 'ledger', {
      name: 'Cash',
      groupId: groupIds.get('cash-in-hand')!,
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      special: 'cash',
    }),
  );
  out.push(
    rec(companyId, 'ledger', {
      name: 'Profit & Loss A/c',
      groupId: null,
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      special: 'profit-loss',
      reserved: true,
    }),
  );

  for (const seed of VOUCHER_TYPE_SEEDS) {
    out.push(
      rec(companyId, 'voucherType', {
        name: seed.name,
        base: seed.name,
        abbreviation: seed.abbr,
        isActive: seed.active ?? true,
        numbering: seed.numbering ?? 'automatic',
        startingNumber: 1,
        useEffectiveDates: false,
        allowZeroValued: false,
        isOptionalByDefault: false,
        commonNarration: true,
        printAfterSave: false,
        reserved: true,
      }),
    );
  }

  out.push(rec(companyId, 'godown', { name: 'Main Location', parentId: null, reserved: true }));
  out.push(
    rec(companyId, 'costCategory', {
      name: 'Primary Cost Category',
      allocateRevenue: true,
      allocateNonRevenue: false,
      reserved: true,
    }),
  );

  return out;
}

/** The Indian financial year (1-Apr → 31-Mar) containing `date`. */
export function financialYearStart(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const startYear = m >= 4 ? y : y - 1;
  return `${startYear}-04-01`;
}

export const INDIAN_STATES = [
  'Andaman & Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra & Nagar Haveli and Daman & Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Other Territory',
];

/** GST state codes (first two digits of a GSTIN). */
export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

export const UQC_CODES = [
  'BAG-BAGS',
  'BAL-BALE',
  'BDL-BUNDLES',
  'BOX-BOX',
  'BTL-BOTTLES',
  'CTN-CARTONS',
  'DOZ-DOZENS',
  'GMS-GRAMMES',
  'KGS-KILOGRAMS',
  'LTR-LITRES',
  'MTR-METERS',
  'NOS-NUMBERS',
  'PAC-PACKS',
  'PCS-PIECES',
  'PRS-PAIRS',
  'ROL-ROLLS',
  'SET-SETS',
  'SQM-SQUARE METERS',
  'THD-THOUSANDS',
  'UNT-UNITS',
  'YDS-YARDS',
  'OTH-OTHERS',
];
