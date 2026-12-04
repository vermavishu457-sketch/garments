/**
 * Accounts books (/admin/tally) — data model.
 *
 * Every master and voucher is one record `{ id, companyId, kind, data }`. The
 * same shape is stored in IndexedDB (local, instant) and in Supabase
 * `tally_records` (cloud copy shared by every admin device).
 *
 * Money: plain numbers in rupees, always rounded to 2 dp with `round2()`.
 * Sign convention everywhere: POSITIVE = DEBIT, NEGATIVE = CREDIT.
 * Dates: ISO `YYYY-MM-DD` strings (no time, no timezone).
 */

export type Kind =
  | 'company'
  | 'group'
  | 'ledger'
  | 'voucherType'
  | 'currency'
  | 'costCategory'
  | 'costCentre'
  | 'stockGroup'
  | 'stockCategory'
  | 'unit'
  | 'godown'
  | 'stockItem'
  | 'voucher'
  | 'budget'
  | 'scenario'
  | 'employeeGroup'
  | 'employee'
  | 'payHead'
  | 'attendanceType'
  | 'gstPortal'
  | 'editLog'
  | 'tdsNature'
  | 'tcsNature'
  | 'securityRole'
  | 'securityUser';

export const KINDS: readonly Kind[] = [
  'company',
  'group',
  'ledger',
  'voucherType',
  'currency',
  'costCategory',
  'costCentre',
  'stockGroup',
  'stockCategory',
  'unit',
  'godown',
  'stockItem',
  'voucher',
  'budget',
  'scenario',
  'employeeGroup',
  'employee',
  'payHead',
  'attendanceType',
  'gstPortal',
  'editLog',
  'tdsNature',
  'tcsNature',
  'securityRole',
  'securityUser',
];

/** ISO date `YYYY-MM-DD`. */
export type ISODate = string;

/* ---------------------------------------------------------------- company -- */

export type GstRegistrationType =
  'regular' | 'composition' | 'unregistered' | 'consumer' | 'sez' | 'overseas';

export interface CompanyFeatures {
  /** Maintain inventory (stock items, godowns, item invoices). */
  inventory: boolean;
  /** Integrate accounts with inventory (closing stock from stock valuation). */
  integrateInventory: boolean;
  /** Maintain bill-wise details (receivables/payables by invoice). */
  billWise: boolean;
  /** Cost centres. */
  costCentres: boolean;
  /** Interest calculation. */
  interest: boolean;
  /** Multiple godowns. */
  multipleGodowns: boolean;
  /** Batches. */
  batches: boolean;
  /** Purchase/sales orders processing. */
  orders: boolean;
  /** Separate discount column on invoices. */
  discountColumn: boolean;
  /** Enable GST. */
  gst: boolean;
  /** Multi-currency. */
  multiCurrency: boolean;
  /** Payroll (not implemented beyond the switch). */
  payroll: boolean;
  /** Budgets & scenarios. */
  budgets: boolean;
  /** Enable multiple Price Levels (price lists per level; adv-inventory). */
  priceLevels?: boolean;
  /** Enable Job Order Processing (Job Work Out/In Orders, Material Out/In against them). (job-work) */
  jobWork?: boolean;
  /** Enable Tax Deducted at Source (TDS). (tds-tcs) */
  tds?: boolean;
  /** Enable Tax Collected at Source (TCS). (tds-tcs) */
  tcs?: boolean;
  /** Enable Edit Log: every change of masters and vouchers is kept (audit trail). (edit-log) */
  editLog?: boolean;
  /**
   * Company under the Companies Act, 2013: its Edit Log (audit trail, Rule 3(1) of the Companies
   * (Accounts) Rules, 2014) cannot be switched off once on. (edit-log)
   */
  companiesAct?: boolean;
  /** Enable Payroll Statutory (PF, ESI, PT, income tax on salary). Needs payroll. (payroll-statutory) */
  payrollStatutory?: boolean;
}

export interface CompanyConfig {
  /** Payment/Receipt/Contra in single-entry mode (TallyPrime default true). */
  singleEntryMode: boolean;
  /** Show Dr/Cr instead of By/To in double-entry vouchers. */
  useDrCr: boolean;
  /** Show narration for each ledger line. */
  narrationPerLine: boolean;
  /** Warn on negative cash balance. */
  warnNegativeCash: boolean;
  /** Show inventory details in reports by default. */
  showInventoryDetails: boolean;
  /** Default report layout: horizontal (T-form) or vertical. */
  verticalStatements: boolean;
}

export interface Company {
  name: string;
  mailingName: string;
  address: string;
  state: string;
  country: string;
  pincode: string;
  phone: string;
  mobile: string;
  fax?: string;
  email: string;
  website: string;
  /** Financial year beginning from (ISO). Usually 1-Apr. */
  fyStart: ISODate;
  /** Books beginning from (ISO). */
  booksFrom: ISODate;
  currencySymbol: string;
  currencyName: string;
  /** Formal name of base currency, e.g. INR. */
  currencyFormal: string;
  gstin: string;
  gstRegistrationType: GstRegistrationType;
  /** Company GST rate details (%): the last fallback for sales / purchase ledgers without a rate (tools). */
  gstRate?: number;
  pan: string;
  /** The company's "current date" (F2). Persisted per company. */
  currentDate?: ISODate;
  features: CompanyFeatures;
  config: CompanyConfig;
  /** Envelope of the Tally XML file this company was imported from. */
  tallySource?: TallySource;
  /** Names of the price levels (F11 "Enable multiple Price Levels"), e.g. ["Wholesale", "Retail"]. (adv-inventory) */
  priceLevels?: string[];
  /** e-Way Bill threshold (consignment value, ₹); default 50,000. (adv-gst, F12 in the e-Way Bill report) */
  ewayBillThreshold?: number;
  /** GST returns marked as filed on the portal (ARN + date), one entry per return and period. (gst-filing) */
  gstFilings?: GstFiling[];
  /** F11 "Set/alter TDS details": deductor details (TAN, deductor type, responsible person). (tds-tcs) */
  tdsDetails?: TdsDeductorDetails;
  /** F11 "Set/alter TCS details": collector details. (tds-tcs) */
  tcsDetails?: TdsDeductorDetails;
  /** Company payroll statutory details: PF, ESI, PT, income tax. (payroll-statutory) */
  payrollStatutory?: PayrollStatutoryDetails;
  /**
   * Group Company (Alt+K → Create → Alt+R): ids of the member companies. A group has no
   * vouchers of its own; its reports consolidate the members. (company-tools)
   */
  groupOf?: string[];
  /**
   * "Control User Access to Company Data" (Security Control): opening the company asks for a user
   * name and password (securityUser records); what each user may do comes from their user role
   * (securityRole). Enforced by this app's UI. (security)
   */
  securityControl?: boolean;
}

/** Company payroll statutory details (payroll-statutory). Missing values take the statutory defaults. */
export interface PayrollStatutoryDetails {
  pf?: {
    /** PF establishment code (e.g. MHBAN0012345000). */
    establishmentCode?: string;
    establishmentName?: string;
    /** PF wage ceiling, default 15,000. */
    wageCeiling?: number;
    /** Restrict EPF contributions to the wage ceiling (default Yes). */
    restrictToCeiling?: boolean;
    /** Rates in % (defaults: employee 12, employer 12, EPS 8.33, admin 0.5, EDLI 0.5, EDLI admin 0). */
    eeRate?: number;
    erRate?: number;
    epsRate?: number;
    adminRate?: number;
    /** Admin charges minimum a month (default 500). */
    adminMin?: number;
    edliRate?: number;
    edliAdminRate?: number;
  };
  esi?: {
    employerCode?: string;
    branchOffice?: string;
    /** ESI eligibility (gross wages a month), default 21,000. */
    eligibility?: number;
    /** Rates in % (defaults: employee 0.75, employer 3.25). */
    eeRate?: number;
    erRate?: number;
    /** No employee share at or below this average daily wage (default 176). */
    eeExemptDailyWage?: number;
  };
  pt?: {
    /** State whose Professional Tax slabs apply. */
    state?: string;
    registrationNo?: string;
    /** Edited slabs (otherwise the state's built-in slabs). */
    slabs?: PtSlabDef[];
    femaleSlabs?: PtSlabDef[];
  };
  incomeTax?: {
    /** Tax deduction account number. */
    tan?: string;
    circle?: string;
    responsiblePerson?: string;
    designation?: string;
    /** Default tax regime of employees (default New). */
    defaultRegime?: 'new' | 'old';
  };
}

/** One Professional Tax slab: monthly gross up to `upTo` (inclusive; null = no limit) gives `amount` (February: `febAmount`). (payroll-statutory) */
export interface PtSlabDef {
  upTo: number | null;
  amount: number;
  febAmount?: number;
}

/** Income-tax declarations of an employee (annual amounts; deductions count in the old regime). (payroll-statutory) */
export interface TaxDeclarations {
  sec80C?: number;
  sec80CCD1B?: number;
  sec80D?: number;
  hraExemption?: number;
  homeLoanInterest?: number;
  otherDeductions?: number;
  /** Salary and TDS from a previous employer in the same year. */
  previousSalary?: number;
  previousTds?: number;
}

/** Statutory pay type of a pay head. (payroll-statutory) */
export type StatutoryPayType =
  'pf-ee' | 'pf-er' | 'eps' | 'edli' | 'pf-admin' | 'edli-admin' | 'esi-ee' | 'esi-er' | 'pt' | 'income-tax';

/** TDS deductor / TCS collector details of the company (F11). (tds-tcs) */
export interface TdsDeductorDetails {
  /** Tax Deduction and Collection Account Number, e.g. "MUMA12345B". */
  tan?: string;
  /** TAN registration number. */
  tanRegNo?: string;
  /** 'government' or 'others' (Form 26Q/27Q/27EQ "Type of Deductor"). */
  deductorType?: 'government' | 'others';
  /** Deductor branch / division. */
  branch?: string;
  /** Person responsible for deduction / collection. */
  responsibleName?: string;
  responsibleSonOf?: string;
  responsibleDesignation?: string;
  responsiblePan?: string;
  responsibleMobile?: string;
  responsibleEmail?: string;
  /** "Ignore IT exemption limit for TDS deduction": deduct from the first rupee. */
  ignoreThreshold?: boolean;
}

/* ---------------------------------------------------------- accounting ---- */

export type GroupNature = 'assets' | 'liabilities' | 'income' | 'expenses';

export interface Group {
  name: string;
  alias?: string;
  /** null → primary group. */
  parentId: string | null;
  /** Only meaningful on primary groups; sub-groups inherit from their primary. */
  nature: GroupNature;
  /** Income/expense primary groups only: does it affect gross profit (Trading A/c)? */
  affectsGrossProfit: boolean;
  /** "Group behaves like a sub-ledger". */
  isSubLedger: boolean;
  /** "Nett Debit/Credit balances for reporting". */
  nettBalances: boolean;
  /** "Used for calculation (for example: taxes, discounts)" — sales/purchase invoices. */
  usedForCalculation: boolean;
  /** Method to allocate when used in purchase invoice. */
  purchaseAllocation?: 'not-applicable' | 'appropriate-by-qty' | 'appropriate-by-value';
  /** GST details at group level (%): ledgers under it without their own rate use it (tools). */
  gstRate?: number;
  /** Predefined by the system (cannot be deleted, name locked). */
  reserved?: boolean;
  /** Stable sort order for predefined groups. */
  order?: number;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export type TaxType = 'gst' | 'tds' | 'tcs' | 'others';
export type GstDutyHead = 'IGST' | 'CGST' | 'SGST' | 'Cess';
export type Taxability = 'taxable' | 'exempt' | 'nil-rated' | 'non-gst';

/** Interest rate basis: per 365-day year, per calendar year (365/366), per 30-day month, per calendar month. */
export type InterestPer = '365-day-year' | 'calendar-year' | '30-day-month' | 'calendar-month';
/** Which balances earn interest. */
export type InterestOn = 'all' | 'debit' | 'credit';
export type InterestRounding = 'none' | 'normal' | 'upward' | 'downward';

export interface BankDetails {
  accountHolder?: string;
  accountNo?: string;
  ifsc?: string;
  swift?: string;
  bankName?: string;
  branch?: string;
}

export interface Ledger {
  name: string;
  alias?: string;
  /** null only for the special "Profit & Loss A/c" ledger (Primary). */
  groupId: string | null;
  /** Opening balance as on books beginning. +Dr / −Cr. */
  openingBalance: number;
  /** Maintain balances bill-by-bill (debtors/creditors). */
  billWise: boolean;
  /** Default credit period in days. */
  creditPeriodDays?: number;
  /** Opening bills (bill-wise opening). Amount signed like openingBalance. */
  openingBills?: { name: string; date: ISODate; amount: number; dueDate?: ISODate }[];
  /** Inventory values are affected (sales/purchase ledgers). */
  inventoryAffected: boolean;
  costCentresApplicable: boolean;
  interestApplicable?: boolean;
  /** Interest parameters (utility.interest-params): rate %, per, on which balances, rounding. */
  interestRate?: number;
  interestPer?: InterestPer;
  interestOn?: InterestOn;
  interestRounding?: InterestRounding;
  /** Rounding limit (e.g. 1 → nearest rupee). */
  interestRoundLimit?: number;
  /** Mailing details. */
  mailingName?: string;
  address?: string;
  state?: string;
  country?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  pan?: string;
  /** GST registration of the party. */
  gstRegistrationType?: GstRegistrationType;
  gstin?: string;
  /** Bank ledgers. */
  bank?: BankDetails;
  /** Duties & Taxes ledgers. */
  taxType?: TaxType;
  gstDutyHead?: GstDutyHead;
  /** Percentage of calculation (for duty ledgers), e.g. 9 for CGST 9%. 0 → derive from items. */
  taxRate?: number;
  /** Sales/purchase ledgers: GST classification fallback when items have none. */
  gstApplicable?: boolean;
  hsn?: string;
  gstRate?: number;
  taxability?: Taxability;
  /** "Type of Ledger" for round-off / discount style ledgers. */
  ledgerKind?: 'normal' | 'round-off' | 'discount';
  /** Special system ledgers. */
  special?: 'profit-loss' | 'cash';
  reserved?: boolean;
  /** Free text notes. */
  notes?: string;
  /** Party default price level (a name from Company.priceLevels): Sales item rates come from it. (adv-inventory) */
  priceLevel?: string;
  /* TDS / TCS (tds-tcs; all optional) */
  /** Party: "Is TDS Deductable" (the party is a deductee). */
  tdsDeductible?: boolean;
  /** Party: deductee type (engine/tds DEDUCTEE_TYPES id, e.g. 'individual', 'company'). */
  deducteeType?: string;
  /**
   * Party: default nature of payment. Expense ledgers with "Is TDS Applicable": their nature.
   * TDS duty ledgers: the nature they deduct (undefined → "Any").
   */
  tdsNatureId?: string;
  /** Expense / purchase / fixed-asset ledgers: "Is TDS Applicable". */
  tdsApplicable?: boolean;
  /** Party: lower / nil deduction certificate u/s 197 (rate %, limit ₹, validity). */
  tdsLowerCert?: {
    certificateNo?: string;
    rate: number;
    limit?: number;
    from?: ISODate;
    to?: ISODate;
  };
  /** Party: "Is TCS Applicable" (the party is a collectee). */
  tcsApplicable?: boolean;
  /** Party: collectee type (same ids as deductee types). */
  collecteeType?: string;
  /** Sales ledgers / TCS duty ledgers / parties: nature of goods for TCS (undefined → "Any" on duty ledgers). */
  tcsNatureId?: string;
  /* Multi-currency (forex; all optional) */
  /** "Currency of ledger" (a currency record id); unset → the company's base currency. */
  currencyId?: string | null;
  /** Opening balance in the ledger's currency: amount signed like openingBalance, rate in base currency per unit. */
  openingForex?: { amount: number; rate: number };
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export type VoucherBase =
  | 'Contra'
  | 'Payment'
  | 'Receipt'
  | 'Journal'
  | 'Sales'
  | 'Purchase'
  | 'Credit Note'
  | 'Debit Note'
  | 'Memorandum'
  | 'Reversing Journal'
  | 'Stock Journal'
  | 'Manufacturing Journal'
  | 'Physical Stock'
  | 'Delivery Note'
  | 'Receipt Note'
  | 'Rejections In'
  | 'Rejections Out'
  | 'Sales Order'
  | 'Purchase Order'
  | 'Material In'
  | 'Material Out'
  | 'Job Work In Order'
  | 'Job Work Out Order'
  | 'Attendance'
  | 'Payroll';

export interface VoucherType {
  name: string;
  alias?: string;
  base: VoucherBase;
  abbreviation: string;
  isActive: boolean;
  numbering: 'automatic' | 'manual' | 'none';
  prefix?: string;
  suffix?: string;
  startingNumber: number;
  /** Width for zero padding, 0 → none. */
  numberWidth?: number;
  preventDuplicates?: boolean;
  useEffectiveDates: boolean;
  allowZeroValued: boolean;
  isOptionalByDefault: boolean;
  /** Common narration (true) or narration per ledger line (false). */
  commonNarration: boolean;
  /** "Allow narration in voucher" (undefined → Yes). */
  allowNarration?: boolean;
  /** Print voucher after saving. */
  printAfterSave: boolean;
  /** Default accounting ledger for item invoices of this type (e.g. "Sales"). */
  defaultLedgerId?: string;
  /** Sales types: "Use for POS invoicing" — entry opens the POS invoice screen. (company-tools) */
  usePos?: boolean;
  /** POS: "Message to print 1 / 2" and "Default title to print" on the receipt. (company-tools) */
  posMessage1?: string;
  posMessage2?: string;
  posTitle?: string;
  reserved?: boolean;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface Currency {
  symbol: string;
  formalName: string;
  decimals: number;
  /** Rate per base unit (simple model). */
  rate?: number;
  reserved?: boolean;
  /* forex additions (all optional) */
  /** ISO 4217 code, e.g. "USD". */
  isoCode?: string;
  /** "Suffix symbol to amount" (e.g. "1,000.00 €"). */
  suffixSymbol?: boolean;
  /** "Word representing amount after decimal", e.g. "Cent". */
  decimalWord?: string;
  /** Rates of Exchange by date (base currency per unit); the latest on/before a date applies. */
  rates?: ForexRate[];
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

/** One date of the Rates of Exchange screen (base currency per unit of the foreign currency). */
export interface ForexRate {
  date: ISODate;
  /** Standard rate (revaluation, journals and contra). */
  standard?: number;
  /** Selling rate ("Specified Selling Rate": sales and sales returns). */
  selling?: number;
  /** Buying rate ("Specified Buying Rate": purchases, receipts and purchase returns). */
  buying?: number;
}

/** An amount in a foreign currency on a ledger entry / bill allocation. */
export interface ForexAmount {
  currencyId: string;
  /** Amount in the foreign currency, signed like the rupee amount it belongs to (+Dr / −Cr). */
  amount: number;
  /** Rate of exchange: base currency per unit (the rate typed in the voucher). */
  rate: number;
}

export interface CostCategory {
  name: string;
  alias?: string;
  allocateRevenue: boolean;
  allocateNonRevenue: boolean;
  reserved?: boolean;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface CostCentre {
  name: string;
  alias?: string;
  categoryId: string;
  parentId: string | null;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface Budget {
  name: string;
  parentId: string | null;
  from: ISODate;
  to: ISODate;
  lines: { kind: 'group' | 'ledger'; refId: string; type: 'on-closing' | 'on-nett'; amount: number }[];
}

export interface Scenario {
  name: string;
  includeActuals: boolean;
  include: string[]; // voucher type ids
  exclude: string[];
}

/* -------------------------------------------------------------- payroll --- */
/* Minimal shapes; the payroll area extends them additively. */

/** One pay head of a salary structure. `rate` is the amount per calculation period (Flat Rate / On Attendance), the rate per unit (On Production) or the default value (As User Defined Value); As Computed Value heads keep 0. */
export interface SalaryLine {
  payHeadId: string;
  rate: number;
}

/** Salary Details of an employee or employee group, effective from a date. */
export interface SalaryStructure {
  effectiveFrom: ISODate;
  lines: SalaryLine[];
}

export interface EmployeeGroup {
  name: string;
  alias?: string;
  parentId: string | null;
  /** "Define salary details" (payroll area). */
  defineSalary?: boolean;
  /** Salary Details by effective date (payroll area). */
  salary?: SalaryStructure[];
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface Employee {
  name: string;
  alias?: string;
  /** Employee group (null = Primary). */
  groupId: string | null;
  joinedOn?: ISODate;
  employeeNo?: string;
  designation?: string;
  /* payroll area additions (all optional) */
  function?: string;
  location?: string;
  gender?: 'male' | 'female' | 'other';
  dateOfBirth?: ISODate;
  bloodGroup?: string;
  fatherName?: string;
  spouseName?: string;
  address?: string;
  phone?: string;
  email?: string;
  /** Date of resignation / retirement. */
  resignedOn?: ISODate;
  /** Bank account the salary is paid to. */
  bank?: BankDetails;
  pan?: string;
  aadhaar?: string;
  /** Universal Account Number (EPFO). */
  uan?: string;
  pfAccountNo?: string;
  esiNo?: string;
  /* payroll-statutory additions (all optional) */
  /** PF date of joining. */
  pfJoinedOn?: ISODate;
  /** PF applicable (default Yes when the Salary Details have PF pay heads). */
  pfApplicable?: boolean;
  /** EPS (pension) applicable (default Yes). */
  epsApplicable?: boolean;
  /** ESI applicable (default Yes; eligibility by wages). */
  esiApplicable?: boolean;
  esiDispensary?: string;
  /** Professional Tax applicable (default Yes). */
  ptApplicable?: boolean;
  /** Income-tax regime (default: the company's, New). */
  taxRegime?: 'new' | 'old';
  /** Old-regime declarations (80C …), previous employer. */
  taxDeclarations?: TaxDeclarations;
  /** "Define salary details". */
  defineSalary?: boolean;
  /** Salary Details by effective date (overrides the group's). */
  salary?: SalaryStructure[];
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface PayHead {
  name: string;
  alias?: string;
  /** "Earnings for Employees", "Deductions from Employees" … */
  payHeadType: string;
  /** The ledger this pay head posts through. */
  ledgerId: string | null;
  /* payroll area additions (all optional) */
  /** Accounting group of the pay head's ledger ("Under"). */
  groupId?: string | null;
  /** "Affect net salary" (default: Yes for earnings/deductions, No for employer contributions). */
  affectNetSalary?: boolean;
  /** "Name to be displayed in payslip". */
  payslipName?: string;
  calculation?: PayHeadCalculation;
  /** "Calculation period": Months (default) or Days. */
  calculationPeriod?: 'months' | 'days';
  /** On Attendance: "Attendance/leave with pay" type giving the payable days. */
  attendanceTypeId?: string | null;
  /** On Attendance: "Attendance/leave without pay" type (payable = days in period − its value) when no with-pay type is set. */
  lopTypeId?: string | null;
  /** On Attendance: per-day basis — the days in the period ('calendar') or a fixed number of days a month. */
  perDayBasis?: 'calendar' | 'user-defined';
  perDayDays?: number;
  /** On Production: the production type whose quantity is paid. */
  productionTypeId?: string | null;
  /** As Computed Value: what the slabs apply to. */
  computeOn?: 'specified' | 'earnings' | 'deductions' | 'subtotal';
  /** As Computed Value on a specified formula: pay heads added / subtracted. */
  computeAdd?: string[];
  computeSubtract?: string[];
  /** As Computed Value: slabs (first slab whose range holds the basis applies). */
  slabs?: PayHeadSlab[];
  rounding?: 'none' | 'normal' | 'upward' | 'downward';
  /** Rounding limit (e.g. 1 → whole rupees). */
  roundingLimit?: number;
  /** Heads that do not affect net salary (employer contributions): the ledger credited (e.g. "PF Payable"). */
  payableLedgerId?: string | null;
  /** Statutory pay type (payroll statutory): PF, EPS, EDLI, admin, ESI, PT, income tax. */
  statutoryType?: StatutoryPayType;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export type PayHeadCalculation =
  'user-defined' | 'flat-rate' | 'on-attendance' | 'on-production' | 'computed';

/** One slab of an As Computed Value pay head. */
export interface PayHeadSlab {
  /** "Amount greater than". */
  from: number;
  /** "Amount up to" (inclusive); null → no upper limit. */
  upTo: number | null;
  type: 'percentage' | 'value';
  value: number;
}

export interface AttendanceType {
  name: string;
  alias?: string;
  type: 'attendance' | 'leave-without-pay' | 'production';
  unitId?: string | null;
  /* payroll area additions (all optional) */
  /** Parent attendance/production type (null = Primary). */
  parentId?: string | null;
  /** Unit shown with the values ("Days" for attendance/leave, e.g. "Pcs" for production). */
  unitName?: string;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

/** Attendance voucher line: an employee's value of one attendance/production type. */
export interface VoucherAttendanceLine {
  employeeId: string;
  attendanceTypeId: string;
  value: number;
}

/** Payroll voucher breakdown: what each employee got per pay head (amounts ≥ 0; the side comes from the pay head type). */
export interface VoucherPayroll {
  /** Payroll Auto Fill period. */
  from?: ISODate;
  to?: ISODate;
  employees: { employeeId: string; lines: { payHeadId: string; amount: number }[] }[];
}

/* ------------------------------------------------------ GST portal data --- */

/** One invoice / note from a GSTR-2A/2B JSON downloaded from the GST portal. */
export interface GstPortalInvoice {
  /** Supplier GSTIN (ctin). */
  ctin: string;
  /** b2b invoice or cdnr credit/debit note. */
  section: string;
  number: string;
  date: ISODate;
  value: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  /** cdnr: 'C' credit note (reduces ITC) / 'D' debit note. (adv-gst) */
  noteType?: 'C' | 'D';
  /** Place of supply (state code, e.g. "27"). */
  pos?: string;
  /** Supply attracts reverse charge. */
  reverseCharge?: boolean;
  /** Supplier trade name (2B trdnm). */
  tradeName?: string;
  /** 2B "ITC availability" (itcavl = 'N' → false). */
  itcAvailable?: boolean;
}

/** One return (2A or 2B) for one period, as imported from the portal file. */
export interface GstPortal {
  returnType: 'GSTR-2A' | 'GSTR-2B';
  /** Return period 'MMYYYY'. */
  period: string;
  gstin: string;
  invoices: GstPortalInvoice[];
  fileName?: string;
  importedAt?: string;
  /** A very large return is split over several records (1-based part / total parts). (adv-gst) */
  part?: number;
  parts?: number;
}

/* ------------------------------------------------------------ inventory --- */

export interface StockGroup {
  name: string;
  alias?: string;
  parentId: string | null;
  /** Should quantities of items be added. */
  addQuantities: boolean;
  gstApplicable?: boolean;
  hsn?: string;
  gstRate?: number;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface StockCategory {
  name: string;
  alias?: string;
  parentId: string | null;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface Unit {
  type: 'simple' | 'compound';
  /** Simple: symbol, e.g. "Pcs". Compound: derived from parts, e.g. "Box of 12 Pcs". */
  symbol: string;
  formalName?: string;
  /** GST Unit Quantity Code, e.g. "PCS-PIECES". */
  uqc?: string;
  decimals: number;
  /** Compound units. */
  firstUnitId?: string;
  conversion?: number;
  secondUnitId?: string;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface Godown {
  name: string;
  alias?: string;
  parentId: string | null;
  address?: string;
  /** Our stock held at third party / third-party stock with us. */
  thirdParty?: boolean;
  /**
   * "Third party stock with us" (job-work): a principal's material we hold as job worker. Stock in
   * this godown is NOT ours — it is left out of item totals and closing stock (Tally XML ISINTERNAL).
   */
  thirdPartyWithUs?: boolean;
  reserved?: boolean;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

export interface StockItem {
  name: string;
  alias?: string;
  partNo?: string;
  description?: string;
  groupId: string | null;
  categoryId: string | null;
  unitId: string | null;
  altUnitId?: string | null;
  /** `altConversion` alt units = `conversion` main units. */
  conversion?: number;
  altConversion?: number;
  /** GST. */
  gstApplicable: boolean;
  hsn?: string;
  gstRate?: number;
  taxability?: Taxability;
  typeOfSupply?: 'goods' | 'services';
  costingMethod: 'avg' | 'fifo' | 'lifo' | 'last-purchase' | 'standard';
  marketValuation: 'avg-price' | 'last-sale' | 'std-price';
  standardCost?: number;
  standardPrice?: number;
  mrp?: number;
  reorderLevel?: number;
  minOrderQty?: number;
  /** Opening balance as on books beginning. */
  openingQty: number;
  openingRate: number;
  openingValue: number;
  openingGodownId?: string | null;
  openingBatch?: string;
  /** "Maintain in batches" (needs the company feature "Enable Batches"). (adv-inventory) */
  batchWise?: boolean;
  /** Batches: "Track date of manufacture". */
  trackMfgDate?: boolean;
  /** Batches: "Use expiry dates". */
  useExpiry?: boolean;
  /** Opening batch dates (when the item tracks them). */
  openingMfgDate?: ISODate;
  openingExpiryDate?: ISODate;
  /** Price lists per price level, each applicable from a date (the latest applicable one wins). */
  priceList?: PriceListEntry[];
  /** Bill of Materials: components consumed to manufacture `unitQty` of this item. */
  bom?: BillOfMaterials;
  /**
   * Opening balance split by godown / batch (set by Split Company Data). When present,
   * openingQty / openingValue / openingRate hold its totals. (company-tools)
   */
  openingAllocations?: OpeningAllocation[];
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

/** One godown / batch line of a stock item's opening balance. (company-tools) */
export interface OpeningAllocation {
  godownId: string | null;
  batch?: string;
  qty: number;
  rate: number;
  value: number;
  mfgDate?: ISODate;
  expiryDate?: ISODate;
}

/** One quantity slab of a price list: Rate (less Disc %) for From ≤ qty < Less Than. (adv-inventory) */
export interface PriceSlab {
  fromQty?: number;
  lessThanQty?: number;
  rate: number;
  /** Discount percentage. */
  discount?: number;
}

export interface PriceListEntry {
  /** Price level name (Company.priceLevels). */
  level: string;
  /** Applicable From. */
  from: ISODate;
  slabs: PriceSlab[];
}

export interface BomComponent {
  stockItemId: string;
  /** Godown to consume from (null → the voucher default). */
  godownId?: string | null;
  /** Quantity needed for BillOfMaterials.unitQty of the finished item. */
  qty: number;
}

export interface BillOfMaterials {
  name: string;
  /** Unit of manufacture: the components are for this quantity of the item. */
  unitQty: number;
  components: BomComponent[];
}

/* -------------------------------------------------------------- vouchers --- */

export type BillRefType = 'new' | 'agst' | 'advance' | 'on-account';

export interface BillAllocation {
  type: BillRefType;
  /** Bill name / invoice no. */
  name: string;
  /** Signed like the ledger entry (+Dr/−Cr). */
  amount: number;
  creditDays?: number;
  /** Forex ledgers: the allocation in the ledger's currency (forex area). */
  forex?: ForexAmount;
}

export interface CostAllocation {
  costCentreId: string;
  amount: number;
}

export interface LedgerEntry {
  id: string;
  ledgerId: string;
  /** +Dr / −Cr. */
  amount: number;
  /** Per-line narration (when common narration is off). */
  narration?: string;
  billAllocations?: BillAllocation[];
  costAllocations?: CostAllocation[];
  /** Banking: instrument & bank reconciliation. */
  transactionType?: 'cheque' | 'e-fund-transfer' | 'cash' | 'others';
  instrumentNo?: string;
  instrumentDate?: ISODate;
  bankDate?: ISODate | null;
  /** Invoice tax lines: computed by GST engine (amount auto-filled). */
  isAutoTax?: boolean;
  /** Rate shown in the invoice "Rate" column for tax lines, e.g. 9 (%). */
  rate?: number;
  /** Amount entered in a foreign currency ("$1,000 @ 83.25"); `amount` stays in the base currency. (forex) */
  forex?: ForexAmount;
  /** Forex Gain/Loss line added automatically when a forex bill is settled at another rate. (forex) */
  isForexGain?: boolean;
}

export interface InventoryEntry {
  id: string;
  stockItemId: string;
  godownId: string | null;
  batch?: string;
  /** Always ≥ 0; direction comes from `inward`. */
  qty: number;
  /** Actual vs billed qty (for free items). */
  billedQty?: number;
  rate: number;
  /** Unit id the rate is "per". */
  perUnitId?: string | null;
  discountPct?: number;
  /** qty × rate − discount, rounded. */
  amount: number;
  /** true → stock comes IN (purchase, credit note, receipt note, stock journal destination). */
  inward: boolean;
  /** Accounting ledger the item value is posted to (sales/purchase ledger). */
  ledgerId?: string | null;
  /** Order / tracking link (delivery note, order) for display only. */
  trackingNo?: string;
  orderNo?: string;
  dueOn?: ISODate;
  /** Batch dates (batch-wise items). (adv-inventory) */
  mfgDate?: ISODate;
  expiryDate?: ISODate;
  description?: string;
  /** Job work (Material In / Out against a job work order): what this stock leg is. (job-work) */
  jobRole?: JobWorkRole;
}

/**
 * Job work stock legs (job-work area, lib/tally/engine/job-work.ts):
 *   issue / issue-in      Material Out to a job worker: out of our godown / into the job worker's godown
 *   receive               Material In: finished goods (or the principal's material, job work in) received
 *   consume               components used up at the job worker's (or the principal's) godown
 *   return / return-out   unused components back: into our godown / out of the job worker's godown
 *   scrap                 scrap or by-product received
 *   produce / deliver     job work in: finished goods made from the principal's material / sent to the principal
 */
export type JobWorkRole =
  'issue' | 'issue-in' | 'receive' | 'consume' | 'return' | 'return-out' | 'scrap' | 'produce' | 'deliver';

/** A component of a Job Work Out / In Order line (from the item's BoM or entered). (job-work) */
export interface JobWorkComponent {
  id: string;
  /** The finished-goods inventory entry of the order this component is for. */
  entryId: string;
  stockItemId: string;
  /** Quantity for the whole ordered quantity of that line. */
  qty: number;
  rate?: number;
  /** Component, or scrap / by-product expected back. */
  type?: 'component' | 'scrap' | 'by-product';
}

/** Job work details of an order or a Material In / Out voucher. (job-work) */
export interface VoucherJobWork {
  /** Orders: components to send (out) / expected from the principal (in). */
  components?: JobWorkComponent[];
  /** Material In / Out: the Job Work Out / In Order it is against (voucher id). */
  orderId?: string | null;
  /** Job worker's godown ("Our stock with third party") / principal's godown ("Third party stock with us"). */
  godownId?: string | null;
  /** Nature of processing done (ITC-04), e.g. "Stitching". */
  nature?: string;
}

export interface Voucher {
  voucherTypeId: string;
  /** Display number as entered/assigned, e.g. "12" or "INV/24-25/12". */
  number: string;
  date: ISODate;
  effectiveDate?: ISODate;
  /** Supplier invoice no. / reference. */
  reference?: string;
  referenceDate?: ISODate;
  narration?: string;
  /** Party ledger for invoices / single-entry "Account" ledger for P/R/C. */
  partyLedgerId?: string | null;
  /** How the voucher was entered (affects the entry screen layout only). */
  mode: 'item-invoice' | 'accounting-invoice' | 'as-voucher' | 'single-entry' | 'double-entry' | 'inventory';
  ledgerEntries: LedgerEntry[];
  inventoryEntries: InventoryEntry[];
  /** Optional vouchers don't affect books (shown in exception reports). */
  isOptional?: boolean;
  isCancelled?: boolean;
  isPostDated?: boolean;
  /** Invoice: party / dispatch details ("I: More Details"). */
  party?: {
    name?: string;
    address?: string;
    state?: string;
    country?: string;
    gstin?: string;
    gstRegistrationType?: GstRegistrationType;
    placeOfSupply?: string;
    consigneeName?: string;
    consigneeAddress?: string;
    consigneeState?: string;
    consigneeGstin?: string;
  };
  dispatch?: {
    deliveryNoteNos?: string;
    dispatchDocNo?: string;
    dispatchedThrough?: string;
    destination?: string;
    carrierName?: string;
    billOfLading?: string;
    vehicleNo?: string;
    orderNos?: string;
    modeOfPayment?: string;
    otherReferences?: string;
    termsOfDelivery?: string;
  };
  eInvoice?: {
    irn?: string;
    ackNo?: string;
    ackDate?: ISODate;
    /** IRN cancelled on the portal (adv-gst). */
    cancelled?: boolean;
    cancelDate?: ISODate;
  };
  eWayBill?: {
    number?: string;
    date?: ISODate;
    /** e-Way Bill details (adv-gst, all optional). */
    validUpto?: ISODate;
    transporterId?: string;
    transporterName?: string;
    mode?: 'road' | 'rail' | 'air' | 'ship';
    vehicleNo?: string;
    /** Approximate distance in km. */
    distance?: number;
  };
  /** Free-form audit info. */
  createdAt?: string;
  createdBy?: string;
  alteredAt?: string;
  /** Attendance vouchers (payroll area): employee × attendance type values. No ledger entries. */
  attendance?: VoucherAttendanceLine[];
  /** Payroll vouchers (payroll area): per-employee pay head breakdown; ledgerEntries hold the accounting. */
  payroll?: VoucherPayroll;
  /** Job Work Orders and Material In / Out against them (job-work area). */
  jobWork?: VoucherJobWork;
  /** Statutory payment (Ctrl+F Stat Payment) / adjustment (Alt+J Stat Adjustment) details. (gst-filing) */
  stat?: VoucherStat;
  /** Export invoice: shipping bill / bill of export (GSTR-1 Table 6A sbpcode / sbnum / sbdt). (gst-filing) */
  shippingBill?: { portCode?: string; number?: string; date?: ISODate };
  /** TDS / TCS statutory payment: challan details (tds-tcs Challan Reconciliation, Form 26Q/27Q/27EQ). */
  tdsChallan?: {
    tax?: 'TDS' | 'TCS';
    bsrCode?: string;
    challanNo?: string;
    challanDate?: ISODate;
    bankName?: string;
  };
  /** POS invoice (company-tools): payment modes, amount tendered and balance returned. */
  pos?: VoucherPos;
  /** Original Tally XML (set by Tally XML import). */
  tally?: TallyOrigin;
}

/** A GST return marked as filed (company.gstFilings). (gst-filing) */
export interface GstFiling {
  ret: 'GSTR-1' | 'GSTR-3B';
  /** Return period "MMYYYY" (quarterly GSTR-1: the last month of the quarter). */
  period: string;
  /** Acknowledgement Reference Number from the portal. */
  arn: string;
  filedOn: ISODate;
  /** Tax period covered (a month, or the quarter of a quarterly GSTR-1). */
  from?: ISODate;
  to?: ISODate;
}

/** Statutory payment / adjustment of a voucher (lib/tally/engine/stat-payment.ts providers). (gst-filing) */
export interface VoucherStat {
  /** Provider id: 'GST' | 'TDS' | 'TCS' | 'PF' | 'ESI' | 'PT' | 'Income Tax' … */
  taxType: string;
  /** Payment (Ctrl+F Stat Payment) or Journal adjustment (Alt+J Stat Adjustment). */
  kind: 'payment' | 'adjustment';
  /** Period the payment / adjustment is for (ISO). */
  from: ISODate;
  to: ISODate;
  /** The provider's sub-choice (GST: tax / interest / late-fee; TDS: section …). */
  option?: string;
  /** Kind of adjustment (Alt+J), e.g. GST 'set-off'. */
  adjustment?: string;
  /** Challan / reference details keyed by the provider's challanFields (GST: cpin, cin, brn, challanDate, bank). */
  challan?: Record<string, string>;
}

/** Payment mode of a POS invoice. (company-tools) */
export type PosMode = 'gift' | 'card' | 'upi' | 'cheque' | 'cash';

/** One payment of a POS invoice: the ledger debited (cash / bank / gift vouchers) and its amount. */
export interface PosPayment {
  mode: PosMode;
  ledgerId: string;
  amount: number;
  /** Card no. / UPI transaction id / cheque no. / gift voucher no. */
  reference?: string;
}

export interface VoucherPos {
  payments: PosPayment[];
  /** Cash tendered by the customer (≥ the cash part). */
  tendered?: number;
  /** Balance returned to the customer (tendered − cash part). */
  returned?: number;
  /** Customer name / mobile printed on the receipt. */
  customer?: string;
}

/* ------------------------------------------------------- Tally XML origin -- */

/**
 * Where an imported master/voucher came from in a Tally XML file (lib/tally/tallyxml).
 * Kept so "Export to Tally XML" can write the SAME element back (byte-for-byte when
 * untouched, patched field-by-field when altered). Screens must keep this field when
 * they save a record (spread the existing data).
 */
export interface TallyOrigin {
  /** The element exactly as it appeared in the source file (`<LEDGER NAME="…">…</LEDGER>`). */
  xml?: string;
  guid?: string;
  masterId?: string;
  alterId?: string;
  remoteId?: string;
  /** Position of the element in the source file(s); export keeps this order. */
  order?: number;
  /** Fingerprint of the mapped data at import; equal → the original XML is written unchanged. */
  hash?: string;
  /** Name used in Tally when ours differs (renamed predefined groups). */
  name?: string;
  /** Wrapper (TALLYMESSAGE) index when one wrapper held several elements. */
  msg?: number;
}

/** Envelope of the Tally XML file a company was imported from (company.data.tallySource). */
export interface TallySource {
  fileName?: string;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be';
  bom: boolean;
  newline: string;
  /** Text before the first data message (XML declaration, ENVELOPE, HEADER, REQUESTDESC …). */
  head: string;
  /** Text after the last data message. */
  tail: string;
  /** Message wrapper, e.g. `<TALLYMESSAGE xmlns:UDF="TallyUDF">` / `</TALLYMESSAGE>` ('' when unwrapped). */
  wrapOpen: string;
  wrapClose: string;
  /** Whitespace between messages, inside a wrapper before / between / after elements. */
  sep: string;
  innerBefore: string;
  innerBetween: string;
  innerAfter: string;
  /** One indentation step used inside elements (Tally: one space). */
  indent: string;
  /** REPORTNAME of the source ("All Masters", "Vouchers", "Day Book" …). */
  reportName?: string;
  /** SVCURRENTCOMPANY / REMOTECMPNAME of the source. */
  companyName?: string;
  /** Elements we don't model (budgets, employees, tax units …), written back verbatim. */
  extras?: { order: number; tag: string; xml: string; msg?: number }[];
  /** Import batches: ids of imported records are derived from (companyId, stamp, order). */
  imports?: { stamp: string; from: number; count: number; fileName?: string; at: string }[];
  /** Next free element order. */
  nextOrder: number;
}

/* -------------------------------------------------------------- edit log --- */
/* Minimal shapes for the completion wave; their owning areas extend them additively. */

/** One change of a master or voucher (Edit Log / audit trail). */
export interface EditLog {
  /** The record that changed. */
  recordId: string;
  recordKind: Kind;
  action: 'create' | 'alter' | 'delete' | 'cancel' | 'import';
  /** 1 for the creation, +1 for every later change. */
  version: number;
  /** ISO timestamp of the change. */
  at: string;
  /** Who made it (signed-in user / security-control user / 'Guest'). */
  user: string;
  /** The record's data BEFORE this change (null for a creation). */
  before: unknown | null;
  /**
   * Import / restore batch marker (edit-log): `version` 0, recordId = the company, `note` says what was
   * imported ("Restore from backup …", "Tally XML import …") and `count` how many records the batch held.
   */
  note?: string;
  count?: number;
}

/* --------------------------------------------------------------- TDS / TCS --- */

/** TDS Nature of Payment (e.g. 194C Payment to Contractors). */
export interface TdsNature {
  name: string;
  section: string;
  /** Rate % for individuals / HUF, for others, and when the deductee has no PAN. */
  rateIndividual: number;
  rateOther: number;
  rateNoPan: number;
  /** Single-transaction and annual (aggregate) threshold, ₹. */
  thresholdSingle: number;
  thresholdAnnual: number;
  /* tds-tcs additions (optional) */
  /** Section code used in Form 26Q / 27Q (e.g. "94C", "4JB"). */
  code?: string;
  /** Payments to non-residents (Form 27Q). */
  nonResident?: boolean;
  /** The single threshold is per month (194-I rent: ₹50,000 for a month or part of a month). */
  thresholdPerMonth?: boolean;
  /** Tax only on the FY aggregate above the annual threshold (194Q: purchases above ₹50 lakh). */
  aggregateExcess?: boolean;
  /** Rate % for a company deductee when it differs from rateOther (194D: 10% company, 2% others). */
  rateCompany?: number;
  /** Not in force (e.g. omitted by a Finance Act); kept for old data, not offered in lists. */
  inactive?: boolean;
  /** Predefined by the system (seeded from the FY table). */
  reserved?: boolean;
  /** Note shown in the master (source of the rate). */
  note?: string;
}

/** TCS Nature of Goods / collection. */
export interface TcsNature {
  name: string;
  section: string;
  rate: number;
  rateNoPan: number;
  threshold: number;
  /* tds-tcs additions (optional) */
  /** Section code used in Form 27EQ (e.g. "6CE" scrap). */
  code?: string;
  /** The threshold is an FY aggregate per buyer and tax is collected only on the excess (206C(1G)). */
  aggregateExcess?: boolean;
  /** Not in force (206C(1H) omitted from 1-Apr-2025). */
  inactive?: boolean;
  reserved?: boolean;
  note?: string;
}

/* --------------------------------------------------------- security control --- */

export interface SecurityRole {
  name: string;
  /** Predefined base: 'owner' | 'data-entry' | 'auditor' | custom name. */
  base: string;
  /**
   * Facilities as "<access>|<facility>" (lib/tally/security/permissions.ts), e.g. "delete|vch:*",
   * "display|rpt:financial", "use|data:backup". Allow beats Disallow at the same specificity level
   * only when it is more specific (see `isAllowed`).
   */
  allow: string[];
  disallow: string[];
  /** Predefined Owner / Data Entry level (name locked; Owner cannot be altered). (security) */
  predefined?: boolean;
  /** Days allowed for back-dated vouchers (before today); null/undefined = no limit. (security) */
  backDays?: number | null;
  /** Set time for auto logout (minutes of inactivity); 0/undefined = never. (security) */
  autoLogoutMinutes?: number;
}

export interface SecurityUser {
  name: string;
  roleId: string | null;
  /** PBKDF2-SHA256 hash and salt (base64); never the password itself. */
  passwordHash: string;
  salt: string;
  /** PBKDF2 rounds used for this hash (default 600,000). (security) */
  iterations?: number;
  /** The company's administrator (created with "Control User Access"; cannot be deleted). (security) */
  administrator?: boolean;
}

/* ------------------------------------------------------------- records ----- */

export interface KindData {
  company: Company;
  group: Group;
  ledger: Ledger;
  voucherType: VoucherType;
  currency: Currency;
  costCategory: CostCategory;
  costCentre: CostCentre;
  stockGroup: StockGroup;
  stockCategory: StockCategory;
  unit: Unit;
  godown: Godown;
  stockItem: StockItem;
  voucher: Voucher;
  budget: Budget;
  scenario: Scenario;
  employeeGroup: EmployeeGroup;
  employee: Employee;
  payHead: PayHead;
  attendanceType: AttendanceType;
  gstPortal: GstPortal;
  editLog: EditLog;
  tdsNature: TdsNature;
  tcsNature: TcsNature;
  securityRole: SecurityRole;
  securityUser: SecurityUser;
}

export interface TallyRecord<K extends Kind = Kind> {
  id: string;
  /** For kind 'company', companyId === id. */
  companyId: string;
  kind: K;
  data: KindData[K];
  deleted: boolean;
  /** ISO timestamp of the last local/remote change. */
  updatedAt: string;
}

/** A record as stored in IndexedDB: the record plus sync bookkeeping. */
export interface LocalRow<K extends Kind = Kind> extends TallyRecord<K> {
  /** Server seq this device last saw for this row (0 → never synced). */
  seq: number;
  /** 1 → changed locally, not yet saved to the cloud. (number so it can be indexed). */
  dirty: 0 | 1;
  /** Set when a pull brought a newer remote version while this row was dirty. */
  remoteSeq?: number;
  /** Local edit counter (bumped on every local change; lets a save know if the row changed mid-push). */
  rev: number;
  /**
   * 1 → a push of this row was attempted while seq was still 0: the server may hold it even
   * though no answer arrived, so a later delete must still be uploaded.
   */
  sent?: 1;
}

/** Row in Supabase `tally_records`. */
export interface RemoteRow {
  id: string;
  company_id: string;
  kind: Kind;
  data: Record<string, unknown>;
  deleted: boolean;
  seq: number;
  updated_at: string;
}

export type Ledgerish = TallyRecord<'ledger'>;

export type MasterKind = Exclude<Kind, 'company' | 'voucher'>;
