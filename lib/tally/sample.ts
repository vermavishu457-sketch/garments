/**
 * Sample books: a realistic Indian garment manufacturer (Maharashtra, GSTIN 27…)
 * with a full year of entries — for demos ("Load Sample Company"), tests and
 * performance runs.
 *
 *   createSampleCompany()            → ~300 vouchers of every kind, ~48 ledgers, 27 items
 *   createLargeDataset(20_000)       → same masters, exactly N vouchers (performance tests)
 *   { fyStart, until, name, seed }   options: which year, last entry date (default year end)
 *
 * Everything is generated from a seeded PRNG, so names, dates and amounts are the
 * same on every call for the same options (only the record ids differ). Every
 * voucher is balanced (Σ ledger entries = 0), invoices are taxed by the real GST
 * engine (engine/gst.ts), stock never goes negative, receipts/payments settle
 * real outstanding bills (bill-wise Agst Ref) and the opening trial balance agrees.
 */
import { defaultCompany, financialYearStart, seedCompany } from './defaults';
import { Books } from './engine/books';
import { computeGst } from './engine/gst';
import { addDays, daysBetween, fyEnd, round2, roundTo, todayISO } from './format';
import { newId } from './ids';
import type { TallyStore } from './store/store';
import type {
  BillAllocation,
  InventoryEntry,
  Kind,
  KindData,
  Ledger,
  LedgerEntry,
  StockItem,
  TallyRecord,
  Voucher,
  VoucherBase,
} from './types';

export const SAMPLE_COMPANY_NAME = 'Sample Garments Pvt. Ltd.';
/** Vouchers in the default sample company. */
export const SAMPLE_VOUCHER_COUNT = 300;

export interface SampleOptions {
  name?: string;
  /** Financial year beginning (ISO). Default: the FY containing today. */
  fyStart?: string;
  /** PRNG seed (same seed → same data). */
  seed?: number;
  /** Last date to put entries on (ISO, inside the year). Default: the end of the financial year. */
  until?: string;
}

export function createSampleCompany(opts: SampleOptions = {}): TallyRecord[] {
  return generate({ ...opts, vouchers: SAMPLE_VOUCHER_COUNT });
}

/** Same company and masters as the sample, with exactly `vouchers` vouchers spread over the year. */
export function createLargeDataset(vouchers: number, opts: SampleOptions = {}): TallyRecord[] {
  return generate({
    name: `${SAMPLE_COMPANY_NAME} (${vouchers.toLocaleString('en-IN')} vouchers)`,
    ...opts,
    vouchers,
  });
}

/* ------------------------------------------------------------------ PRNG --- */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------- master data -- */

interface PartySeed {
  name: string;
  state: string;
  gstin: string;
  city: string;
  pincode: string;
  /** Opening bills (amount, days before books beginning). */
  bills: [number, number][];
}

const DEBTORS: PartySeed[] = [
  {
    name: 'Mumbai Fashion House',
    state: 'Maharashtra',
    gstin: '27AAFFM4821K1Z3',
    city: 'Dadar, Mumbai',
    pincode: '400014',
    bills: [
      [118000, 40],
      [64500, 12],
    ],
  },
  {
    name: 'Pune Retail Mart',
    state: 'Maharashtra',
    gstin: '27AAGCP7314L1Z9',
    city: 'Shivajinagar, Pune',
    pincode: '411005',
    bills: [[92400, 25]],
  },
  {
    name: 'Nagpur Textile Traders',
    state: 'Maharashtra',
    gstin: '27AAHFN2290M1Z1',
    city: 'Itwari, Nagpur',
    pincode: '440002',
    bills: [[56700, 33]],
  },
  {
    name: 'Nashik Uniform Centre',
    state: 'Maharashtra',
    gstin: '27ABCFN6612P1Z6',
    city: 'College Road, Nashik',
    pincode: '422005',
    bills: [],
  },
  {
    name: 'Surat Style Hub',
    state: 'Gujarat',
    gstin: '24AAKFS9081Q1Z4',
    city: 'Ring Road, Surat',
    pincode: '395002',
    bills: [[143800, 52]],
  },
  {
    name: 'Delhi Garment Bazaar',
    state: 'Delhi',
    gstin: '07AAMFD5530R1Z2',
    city: 'Gandhi Nagar, Delhi',
    pincode: '110031',
    bills: [[87150, 18]],
  },
  {
    name: 'Bengaluru Kids Wear',
    state: 'Karnataka',
    gstin: '29AANFB1468S1Z7',
    city: 'Chickpet, Bengaluru',
    pincode: '560053',
    bills: [],
  },
];

const CREDITORS: PartySeed[] = [
  {
    name: 'Shah Fabrics',
    state: 'Gujarat',
    gstin: '24AAPFS3317T1Z5',
    city: 'Kalupur, Ahmedabad',
    pincode: '380002',
    bills: [[168000, 35]],
  },
  {
    name: 'Tiruppur Knit Yarns',
    state: 'Tamil Nadu',
    gstin: '33AAQFT8802U1Z8',
    city: 'Avinashi Road, Tiruppur',
    pincode: '641603',
    bills: [[74200, 20]],
  },
  {
    name: 'Bhiwandi Weaving Co.',
    state: 'Maharashtra',
    gstin: '27AARFB4475V1Z0',
    city: 'Kalyan Road, Bhiwandi',
    pincode: '421302',
    bills: [[95600, 28]],
  },
  {
    name: 'Mumbai Trims & Accessories',
    state: 'Maharashtra',
    gstin: '27AASFM6649W1Z2',
    city: 'Masjid Bunder, Mumbai',
    pincode: '400009',
    bills: [[23800, 15]],
  },
  {
    name: 'Ludhiana Hosiery Mills',
    state: 'Punjab',
    gstin: '03AATFL2093X1Z6',
    city: 'Industrial Area, Ludhiana',
    pincode: '141003',
    bills: [],
  },
  {
    name: 'Raj Stitching Works',
    state: 'Maharashtra',
    gstin: '27AAUFR7758Y1Z9',
    city: 'Bhiwandi',
    pincode: '421302',
    bills: [[42000, 10]],
  },
  {
    name: 'Swift Logistics',
    state: 'Maharashtra',
    gstin: '27AAVFS1186Z1Z4',
    city: 'Andheri East, Mumbai',
    pincode: '400069',
    bills: [[12600, 8]],
  },
];

type UnitKey = 'Pcs' | 'Mtr' | 'Kg' | 'Box' | 'Box of 12 Pcs';

interface ItemSeed {
  name: string;
  group: 'Fabric' | 'Trims' | 'Finished Goods';
  unit: UnitKey;
  hsn: string;
  gst: number;
  /** Purchase / standard cost per unit. */
  cost: number;
  /** Selling price per unit (finished goods). */
  price?: number;
  openingQty: number;
  /** Fabric item + metres per piece (finished goods). */
  bom?: { fabric: string; perPiece: number; trims: [string, number][] };
}

const STD_TRIMS: [string, number][] = [
  ['Woven Labels', 1],
  ['Hang Tags', 1],
  ['Sewing Thread Cone', 0.02],
  ['Poly Bags', 0.02],
];

const ITEMS: ItemSeed[] = [
  // Fabric (kept at the Factory)
  {
    name: 'Cotton Poplin Fabric',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5208',
    gst: 5,
    cost: 86,
    openingQty: 2400,
  },
  {
    name: 'Cotton Twill Fabric',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5209',
    gst: 5,
    cost: 124,
    openingQty: 1800,
  },
  {
    name: 'Denim Fabric 12 oz',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5211',
    gst: 5,
    cost: 182,
    openingQty: 1500,
  },
  {
    name: 'Rayon Printed Fabric',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5408',
    gst: 5,
    cost: 112,
    openingQty: 2000,
  },
  {
    name: 'Polyester Georgette',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5407',
    gst: 5,
    cost: 96,
    openingQty: 900,
  },
  {
    name: 'Linen Blend Fabric',
    group: 'Fabric',
    unit: 'Mtr',
    hsn: '5309',
    gst: 5,
    cost: 265,
    openingQty: 600,
  },
  {
    name: 'Knitted Jersey Fabric',
    group: 'Fabric',
    unit: 'Kg',
    hsn: '6006',
    gst: 5,
    cost: 410,
    openingQty: 650,
  },
  // Trims (kept at the Main Location)
  {
    name: 'Shirt Buttons 14L',
    group: 'Trims',
    unit: 'Box of 12 Pcs',
    hsn: '9606',
    gst: 12,
    cost: 30,
    openingQty: 1200,
  },
  {
    name: 'Metal Zippers 7 inch',
    group: 'Trims',
    unit: 'Pcs',
    hsn: '9607',
    gst: 12,
    cost: 6.5,
    openingQty: 4000,
  },
  {
    name: 'Sewing Thread Cone',
    group: 'Trims',
    unit: 'Pcs',
    hsn: '5401',
    gst: 12,
    cost: 48,
    openingQty: 300,
  },
  { name: 'Woven Labels', group: 'Trims', unit: 'Pcs', hsn: '5807', gst: 12, cost: 1.2, openingQty: 25000 },
  { name: 'Hang Tags', group: 'Trims', unit: 'Pcs', hsn: '4821', gst: 12, cost: 0.8, openingQty: 25000 },
  { name: 'Poly Bags', group: 'Trims', unit: 'Kg', hsn: '3923', gst: 18, cost: 165, openingQty: 220 },
  { name: 'Elastic Tape', group: 'Trims', unit: 'Mtr', hsn: '5806', gst: 12, cost: 4.5, openingQty: 6000 },
  {
    name: 'Corrugated Cartons',
    group: 'Trims',
    unit: 'Box',
    hsn: '4819',
    gst: 18,
    cost: 28,
    openingQty: 800,
  },
  // Finished goods
  {
    name: "Men's Formal Shirt",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6205',
    gst: 5,
    cost: 226,
    price: 480,
    openingQty: 600,
    bom: {
      fabric: 'Cotton Poplin Fabric',
      perPiece: 1.6,
      trims: [['Shirt Buttons 14L', 0.75], ...STD_TRIMS],
    },
  },
  {
    name: "Men's Casual Shirt",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6205',
    gst: 5,
    cost: 457,
    price: 820,
    openingQty: 700,
    bom: { fabric: 'Linen Blend Fabric', perPiece: 1.4, trims: [['Shirt Buttons 14L', 0.67], ...STD_TRIMS] },
  },
  {
    name: "Men's Denim Jeans",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6203',
    gst: 5,
    cost: 340,
    price: 720,
    openingQty: 500,
    bom: { fabric: 'Denim Fabric 12 oz', perPiece: 1.3, trims: [['Metal Zippers 7 inch', 1], ...STD_TRIMS] },
  },
  {
    name: "Men's Chino Trousers",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6203',
    gst: 5,
    cost: 248,
    price: 560,
    openingQty: 450,
    bom: {
      fabric: 'Cotton Twill Fabric',
      perPiece: 1.25,
      trims: [['Metal Zippers 7 inch', 1], ...STD_TRIMS],
    },
  },
  {
    name: "Women's Kurti",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6204',
    gst: 5,
    cost: 213,
    price: 390,
    openingQty: 900,
    bom: { fabric: 'Rayon Printed Fabric', perPiece: 1.4, trims: STD_TRIMS },
  },
  {
    name: "Women's Palazzo",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6204',
    gst: 5,
    cost: 194,
    price: 340,
    openingQty: 800,
    bom: { fabric: 'Polyester Georgette', perPiece: 1.5, trims: [['Elastic Tape', 0.8], ...STD_TRIMS] },
  },
  {
    name: 'Kids T-Shirt',
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6109',
    gst: 5,
    cost: 80,
    price: 160,
    openingQty: 1500,
    bom: { fabric: 'Knitted Jersey Fabric', perPiece: 0.12, trims: STD_TRIMS },
  },
  {
    name: 'Polo T-Shirt',
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6105',
    gst: 5,
    cost: 139,
    price: 280,
    openingQty: 1100,
    bom: {
      fabric: 'Knitted Jersey Fabric',
      perPiece: 0.22,
      trims: [['Shirt Buttons 14L', 0.25], ...STD_TRIMS],
    },
  },
  {
    name: 'School Uniform Set',
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6203',
    gst: 5,
    cost: 354,
    price: 620,
    openingQty: 400,
    bom: { fabric: 'Cotton Twill Fabric', perPiece: 2.1, trims: [['Shirt Buttons 14L', 0.6], ...STD_TRIMS] },
  },
  {
    name: 'Track Pants',
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6103',
    gst: 5,
    cost: 168,
    price: 330,
    openingQty: 700,
    bom: { fabric: 'Knitted Jersey Fabric', perPiece: 0.3, trims: [['Elastic Tape', 0.9], ...STD_TRIMS] },
  },
  {
    name: 'Hoodie Sweatshirt',
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6110',
    gst: 5,
    cost: 328,
    price: 690,
    openingQty: 300,
    bom: {
      fabric: 'Knitted Jersey Fabric',
      perPiece: 0.55,
      trims: [['Metal Zippers 7 inch', 1], ...STD_TRIMS],
    },
  },
  {
    name: "Men's Blazer",
    group: 'Finished Goods',
    unit: 'Pcs',
    hsn: '6203',
    gst: 12,
    cost: 790,
    price: 1850,
    openingQty: 120,
    bom: { fabric: 'Cotton Twill Fabric', perPiece: 2.5, trims: [['Shirt Buttons 14L', 0.5], ...STD_TRIMS] },
  },
];

/* -------------------------------------------------------------- generator -- */

type Slot =
  'S' | 'P' | 'R' | 'PP' | 'PE' | 'C' | 'J' | 'MFG' | 'TRF' | 'CN' | 'DBN' | 'DN' | 'SO' | 'PO' | 'PHY';

/** One cycle of 50 vouchers; shuffled per cycle. */
const CYCLE: [Slot, number][] = [
  ['S', 13],
  ['P', 7],
  ['R', 9],
  ['PP', 6],
  ['PE', 2],
  ['C', 2],
  ['J', 2],
  ['MFG', 2],
  ['TRF', 1],
  ['CN', 1],
  ['DBN', 1],
  ['DN', 1],
  ['SO', 1],
  ['PO', 1],
  ['PHY', 1],
];

interface OpenBill {
  name: string;
  date: string;
  /** Remaining amount, positive. */
  due: number;
}

function generate(opts: SampleOptions & { vouchers: number }): TallyRecord[] {
  const rnd = mulberry32(opts.seed ?? 20260401);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));

  const fyStart = opts.fyStart ?? financialYearStart(todayISO());
  const fyLast = fyEnd(fyStart);
  const now = new Date().toISOString();

  const company = defaultCompany({
    name: opts.name ?? SAMPLE_COMPANY_NAME,
    fyStart,
    mailingName: opts.name ?? SAMPLE_COMPANY_NAME,
    address: 'Plot No. 14, MIDC Industrial Area\nKalyan Road, Bhiwandi\nDist. Thane',
    state: 'Maharashtra',
    country: 'India',
    pincode: '421302',
    phone: '022-25530000',
    mobile: '9800000000',
    email: 'accounts@samplegarments.example',
    website: 'www.samplegarments.example',
    gstin: '27AABCS1429B1Z5',
    gstRegistrationType: 'regular',
    pan: 'AABCS1429B',
  });
  const records: TallyRecord[] = seedCompany(company);
  const companyId = records[0]!.id;

  const rec = <K extends Kind>(kind: K, data: KindData[K]): TallyRecord<K> => {
    const r: TallyRecord<K> = { id: newId(), companyId, kind, data, deleted: false, updatedAt: now };
    records.push(r as TallyRecord);
    return r;
  };
  const groupId = (name: string) =>
    records.find((r) => r.kind === 'group' && (r.data as { name: string }).name === name)!.id;
  const voucherTypeIds = new Map(
    records.filter((r) => r.kind === 'voucherType').map((r) => [(r.data as { name: string }).name, r.id]),
  );
  const vtId = (base: VoucherBase) => voucherTypeIds.get(base)!;
  const cashRec = records.find(
    (r) => r.kind === 'ledger' && (r.data as Ledger).special === 'cash',
  ) as TallyRecord<'ledger'>;
  const plRec = records.find(
    (r) => r.kind === 'ledger' && (r.data as Ledger).special === 'profit-loss',
  ) as TallyRecord<'ledger'>;
  const mainGodown = records.find((r) => r.kind === 'godown')!.id;

  /* ---- ledgers ---- */
  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}): string =>
    rec('ledger', {
      name,
      groupId: groupId(group),
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      ...extra,
    }).id;

  cashRec.data = { ...cashRec.data, openingBalance: 45000 };
  const L = {
    capital: ledger('Share Capital', 'Capital Account', { openingBalance: -2500000 }),
    loan: ledger('HDFC Term Loan', 'Secured Loans', { openingBalance: -1200000 }),
    hdfc: ledger('HDFC Bank A/c', 'Bank Accounts', {
      openingBalance: 1200000,
      bank: {
        accountHolder: company.name,
        accountNo: '50200012345678',
        ifsc: 'HDFC0000543',
        bankName: 'HDFC Bank',
        branch: 'Bhiwandi',
      },
    }),
    sbi: ledger('State Bank of India A/c', 'Bank Accounts', {
      openingBalance: 600000,
      bank: {
        accountHolder: company.name,
        accountNo: '38765432109',
        ifsc: 'SBIN0001234',
        bankName: 'State Bank of India',
        branch: 'Thane',
      },
    }),
    cash: cashRec.id,
    plant: ledger('Plant & Machinery', 'Fixed Assets', { openingBalance: 1800000 }),
    furniture: ledger('Furniture & Fixtures', 'Fixed Assets', { openingBalance: 240000 }),
    computers: ledger('Computers', 'Fixed Assets', { openingBalance: 110000 }),
    deposit: ledger('MSEDCL Electricity Deposit', 'Deposits (Asset)', { openingBalance: 50000 }),
    staffAdvance: ledger('Advance to Staff', 'Loans & Advances (Asset)', { openingBalance: 15000 }),
    sales: ledger('Sales A/c', 'Sales Accounts', { inventoryAffected: true, gstApplicable: true }),
    purchase: ledger('Purchase A/c', 'Purchase Accounts', { inventoryAffected: true, gstApplicable: true }),
    jobWork: ledger('Job Work Charges', 'Direct Expenses'),
    freightIn: ledger('Freight Inward', 'Direct Expenses'),
    wages: ledger('Factory Wages', 'Direct Expenses'),
    salaries: ledger('Salaries', 'Indirect Expenses'),
    rent: ledger('Rent', 'Indirect Expenses'),
    electricity: ledger('Electricity Charges', 'Indirect Expenses'),
    telephone: ledger('Telephone & Internet', 'Indirect Expenses'),
    printing: ledger('Printing & Stationery', 'Indirect Expenses'),
    freightOut: ledger('Freight Outward', 'Indirect Expenses'),
    bankCharges: ledger('Bank Charges', 'Indirect Expenses'),
    office: ledger('Office Expenses', 'Indirect Expenses'),
    depreciation: ledger('Depreciation', 'Indirect Expenses'),
    roundOff: ledger('Round Off', 'Indirect Expenses', { ledgerKind: 'round-off' }),
    discountReceived: ledger('Discount Received', 'Indirect Incomes'),
    interest: ledger('Interest Received', 'Indirect Incomes'),
    outCgst: ledger('Output CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST', taxRate: 0 }),
    outSgst: ledger('Output SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST', taxRate: 0 }),
    outIgst: ledger('Output IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST', taxRate: 0 }),
    inCgst: ledger('Input CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST', taxRate: 0 }),
    inSgst: ledger('Input SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST', taxRate: 0 }),
    inIgst: ledger('Input IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST', taxRate: 0 }),
  };

  const billsOf = new Map<string, OpenBill[]>();
  const partyLedger = (p: PartySeed, group: 'Sundry Debtors' | 'Sundry Creditors'): string => {
    const sign = group === 'Sundry Debtors' ? 1 : -1;
    const openingBills = p.bills.map(([amount, daysBefore], i) => ({
      name: `${group === 'Sundry Debtors' ? 'OB' : 'SUP'}/${String(i + 1).padStart(3, '0')}-${p.name.slice(0, 3).toUpperCase()}`,
      date: addDays(fyStart, -daysBefore),
      amount: sign * amount,
      dueDate: addDays(fyStart, -daysBefore + 30),
    }));
    const id = ledger(p.name, group, {
      openingBalance: round2(openingBills.reduce((s, b) => s + b.amount, 0)),
      openingBills,
      billWise: true,
      creditPeriodDays: 30,
      mailingName: p.name,
      address: p.city,
      state: p.state,
      country: 'India',
      pincode: p.pincode,
      gstRegistrationType: 'regular',
      gstin: p.gstin,
      pan: p.gstin.slice(2, 12),
    });
    billsOf.set(
      id,
      openingBills.map((b) => ({ name: b.name, date: b.date, due: Math.abs(b.amount) })),
    );
    return id;
  };
  const debtors = DEBTORS.map((p) => ({ seed: p, id: partyLedger(p, 'Sundry Debtors') }));
  const creditors = CREDITORS.map((p) => ({ seed: p, id: partyLedger(p, 'Sundry Creditors') }));
  const creditorByName = (name: string) => creditors.find((c) => c.seed.name === name)!;
  const fabricSuppliers = [
    'Shah Fabrics',
    'Tiruppur Knit Yarns',
    'Bhiwandi Weaving Co.',
    'Ludhiana Hosiery Mills',
  ].map(creditorByName);
  const trimsSupplier = creditorByName('Mumbai Trims & Accessories');
  const jobWorker = creditorByName('Raj Stitching Works');
  const transporter = creditorByName('Swift Logistics');

  /* ---- inventory masters ---- */
  const unit = (symbol: string, formalName: string, uqc: string, decimals: number) =>
    rec('unit', { type: 'simple', symbol, formalName, uqc, decimals }).id;
  const units: Record<UnitKey, string> = {
    Pcs: unit('Pcs', 'Pieces', 'PCS-PIECES', 0),
    Mtr: unit('Mtr', 'Metres', 'MTR-METERS', 2),
    Kg: unit('Kg', 'Kilograms', 'KGS-KILOGRAMS', 3),
    Box: unit('Box', 'Box', 'BOX-BOX', 0),
    'Box of 12 Pcs': '',
  };
  units['Box of 12 Pcs'] = rec('unit', {
    type: 'compound',
    symbol: 'Box of 12 Pcs',
    decimals: 0,
    firstUnitId: units.Box,
    conversion: 12,
    secondUnitId: units.Pcs,
  }).id;
  const unitDecimals: Record<UnitKey, number> = { Pcs: 0, Mtr: 2, Kg: 3, Box: 0, 'Box of 12 Pcs': 0 };

  const factory = rec('godown', {
    name: 'Factory',
    parentId: null,
    address: 'Plot No. 14, MIDC, Bhiwandi',
  }).id;
  const showroom = rec('godown', {
    name: 'Showroom',
    parentId: null,
    address: 'Shop 3, Linking Road, Bandra West, Mumbai',
  }).id;

  const stockGroups = {
    Fabric: rec('stockGroup', {
      name: 'Fabric',
      parentId: null,
      addQuantities: true,
      gstApplicable: true,
      gstRate: 5,
    }).id,
    Trims: rec('stockGroup', { name: 'Trims', parentId: null, addQuantities: false }).id,
    'Finished Goods': rec('stockGroup', { name: 'Finished Goods', parentId: null, addQuantities: true }).id,
  };

  interface ItemInfo {
    id: string;
    seed: ItemSeed;
    decimals: number;
    godown: string;
  }
  const items: ItemInfo[] = ITEMS.map((s) => {
    const godown = s.group === 'Fabric' ? factory : mainGodown;
    const data: StockItem = {
      name: s.name,
      groupId: stockGroups[s.group],
      categoryId: null,
      unitId: units[s.unit],
      gstApplicable: true,
      hsn: s.hsn,
      gstRate: s.gst,
      taxability: 'taxable',
      typeOfSupply: 'goods',
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      standardCost: s.cost,
      standardPrice: s.price,
      mrp: s.price ? Math.round((s.price * 1.6) / 10) * 10 - 1 : undefined,
      reorderLevel: s.group === 'Finished Goods' ? 200 : undefined,
      openingQty: s.openingQty,
      openingRate: s.cost,
      openingValue: round2(s.openingQty * s.cost),
      openingGodownId: godown,
    };
    return { id: rec('stockItem', data).id, seed: s, decimals: unitDecimals[s.unit], godown };
  });
  const itemByName = new Map(items.map((i) => [i.seed.name, i]));
  const finished = items.filter((i) => i.seed.group === 'Finished Goods');
  const fabrics = items.filter((i) => i.seed.group === 'Fabric');
  const trims = items.filter((i) => i.seed.group === 'Trims');

  // Opening trial balance must agree: the P&L A/c carries the accumulated profit (balancing figure).
  {
    let sum = 0;
    for (const r of records)
      if (r.kind === 'ledger' && r !== plRec) sum += (r.data as Ledger).openingBalance || 0;
    for (const i of items) sum += round2(i.seed.openingQty * i.seed.cost);
    plRec.data = { ...plRec.data, openingBalance: round2(-sum) };
  }

  /* ---- engine view of the masters (for GST) ---- */
  const byId = new Map(records.map((r) => [r.id, r]));
  const fakeStore = {
    get: (id: string | null | undefined) => (id ? byId.get(id) : undefined),
    list: (_cid: string, kind: Kind) => records.filter((r) => r.kind === kind),
  } as unknown as TallyStore;
  const books = new Books(fakeStore, companyId);

  /* ---- running state ---- */
  const stock = new Map<string, number>(); // itemId|godownId → qty
  const sk = (item: string, godown: string) => `${item}|${godown}`;
  for (const i of items) stock.set(sk(i.id, i.godown), i.seed.openingQty);
  const qtyAt = (item: string, godown: string) => stock.get(sk(item, godown)) ?? 0;
  const move = (item: ItemInfo, godown: string, delta: number) =>
    stock.set(sk(item.id, godown), roundTo(qtyAt(item.id, godown) + delta, item.decimals));

  const numbers = new Map<string, number>();
  const nextNo = (base: VoucherBase) => {
    const n = (numbers.get(base) ?? 0) + 1;
    numbers.set(base, n);
    return String(n);
  };
  const sales: {
    id: string;
    number: string;
    party: string;
    lines: InventoryEntry[];
    date: string;
    total: number;
  }[] = [];
  const purchases: {
    number: string;
    ref: string;
    party: string;
    lines: InventoryEntry[];
    date: string;
    total: number;
  }[] = [];
  const pendingDn: { party: (typeof debtors)[number]; number: string; lines: InventoryEntry[] }[] = [];
  let seqNo = 0;

  const line = (ledgerId: string, amount: number, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({
    id: newId(),
    ledgerId,
    amount: round2(amount),
    ...extra,
  });

  const emit = (
    base: VoucherBase,
    date: string,
    data: Omit<Voucher, 'voucherTypeId' | 'number' | 'date'> & { number?: string },
  ) => {
    const number = data.number ?? nextNo(base);
    const total = round2(data.ledgerEntries.reduce((s, e) => s + e.amount, 0));
    if (total !== 0) throw new Error(`sample: unbalanced ${base} ${number} (${total})`);
    seqNo++;
    const v: Voucher = {
      ...data,
      voucherTypeId: vtId(base),
      number,
      date,
      createdAt: `${date}T09:00:00.${String(seqNo % 1000).padStart(3, '0')}Z`,
      createdBy: 'Sample data',
    };
    return rec('voucher', v);
  };

  /** GST + round-off lines for an invoice. `sign` = sign of the sales/purchase ledger line (−1 sales, +1 purchase). */
  const taxLines = (
    lines: { stockItemId: string; ledgerId: string; amount: number }[],
    state: string,
    taxLedgers: string[],
    sign: 1 | -1,
  ) => {
    const gst = computeGst(books, lines, taxLedgers, state);
    const out: LedgerEntry[] = [];
    let tax = 0;
    for (const id of taxLedgers) {
      const t = gst.get(id);
      if (!t || !t.amount) continue;
      tax += t.amount;
      out.push(line(id, sign * t.amount, { isAutoTax: true, rate: t.rate }));
    }
    const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
    const exact = round2(subtotal + tax);
    const rounded = Math.round(exact);
    const diff = round2(rounded - exact);
    if (diff) out.push(line(L.roundOff, sign * diff));
    return { taxes: out, subtotal, total: rounded };
  };

  const salesTaxes = [L.outCgst, L.outSgst, L.outIgst];
  const purchaseTaxes = [L.inCgst, L.inSgst, L.inIgst];

  const invLine = (
    item: ItemInfo,
    godown: string,
    qty: number,
    rate: number,
    inward: boolean,
    ledgerId: string | null,
    extra: Partial<InventoryEntry> = {},
  ): InventoryEntry => ({
    id: newId(),
    stockItemId: item.id,
    godownId: godown,
    qty,
    rate,
    perUnitId: item.seed.unit ? units[item.seed.unit] : null,
    amount: round2(qty * rate),
    inward,
    ledgerId,
    ...extra,
  });

  const partyBlock = (p: PartySeed): Voucher['party'] => ({
    name: p.name,
    address: p.city,
    state: p.state,
    country: 'India',
    gstin: p.gstin,
    gstRegistrationType: 'regular',
    placeOfSupply: p.state,
  });

  /* ---- voucher builders (each returns false when it cannot run now) ---- */

  const sellFrom = (godown: string): InventoryEntry[] => {
    const count = int(1, 4);
    const chosen = new Set<ItemInfo>();
    const lines: InventoryEntry[] = [];
    for (let k = 0; k < count * 3 && chosen.size < count; k++) {
      const it = pick(finished);
      if (chosen.has(it)) continue;
      const have = qtyAt(it.id, godown);
      if (have < 10) continue;
      const qty = Math.min(have, int(3, 25) * 10);
      chosen.add(it);
      // Rates vary a little by customer and season.
      const rate = round2(it.seed.price! * (1 - pick([0, 0, 0.03, 0.05, 0.08])));
      lines.push(invLine(it, godown, qty, rate, false, L.sales));
    }
    return lines;
  };
  /** Finished goods to sell: from the Showroom now and then, else from the Main Location. */
  const sellLines = (): InventoryEntry[] | null => {
    const fromShowroom = rnd() < 0.3 ? sellFrom(showroom) : [];
    const lines = fromShowroom.length ? fromShowroom : sellFrom(mainGodown);
    return lines.length ? lines : null;
  };

  const salesInvoice = (date: string, fromDn?: (typeof pendingDn)[number]): boolean => {
    const party = fromDn?.party ?? pick(debtors);
    let lines: InventoryEntry[];
    if (fromDn) {
      lines = fromDn.lines.map((l) => ({ ...l, id: newId(), ledgerId: L.sales, trackingNo: fromDn.number }));
    } else {
      const sold = sellLines();
      if (!sold) return false;
      lines = sold;
      for (const l of lines)
        move(
          items.find((i) => i.id === l.stockItemId)!,
          l.godownId!,
          -l.qty,
        );
    }
    const t = taxLines(
      lines.map((l) => ({ stockItemId: l.stockItemId, ledgerId: L.sales, amount: l.amount })),
      party.seed.state,
      salesTaxes,
      -1,
    );
    const number = nextNo('Sales');
    const v = emit('Sales', date, {
      number,
      mode: 'item-invoice',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      dispatch: fromDn
        ? {
            deliveryNoteNos: fromDn.number,
            dispatchedThrough: 'Swift Logistics',
            destination: party.seed.city,
          }
        : {
            dispatchedThrough: pick(['By Road', 'Swift Logistics', 'Courier']),
            destination: party.seed.city,
          },
      narration: fromDn
        ? `Being goods sold against Delivery Note ${fromDn.number}.`
        : 'Being goods sold on credit.',
      ledgerEntries: [
        line(party.id, t.total, {
          billAllocations: [{ type: 'new', name: number, amount: t.total, creditDays: 30 }],
        }),
        line(L.sales, -t.subtotal),
        ...t.taxes,
      ],
      inventoryEntries: lines,
    });
    sales.push({ id: v.id, number, party: party.id, lines, date, total: t.total });
    billsOf.get(party.id)!.push({ name: number, date, due: t.total });
    return true;
  };

  const purchaseInvoice = (date: string, kind?: 'fabric' | 'trims'): boolean => {
    const wantFabric = kind ? kind === 'fabric' : rnd() < 0.6;
    const party = wantFabric ? pick(fabricSuppliers) : trimsSupplier;
    const pool = wantFabric ? fabrics : trims;
    const count = int(1, 3);
    const chosen = new Set<ItemInfo>();
    const lines: InventoryEntry[] = [];
    while (chosen.size < count) {
      const it = pick(pool);
      if (chosen.has(it)) continue;
      chosen.add(it);
      const base =
        it.seed.unit === 'Mtr'
          ? int(4, 12) * 100
          : it.seed.unit === 'Kg'
            ? int(2, 8) * 50
            : it.seed.cost < 5
              ? int(5, 20) * 1000
              : int(2, 10) * 100;
      const qty = roundTo(base, it.decimals);
      const rate = round2(it.seed.cost * (1 + pick([0, 0, 0.02, -0.02, 0.04])));
      lines.push(invLine(it, it.godown, qty, rate, true, L.purchase));
      move(it, it.godown, qty);
    }
    const t = taxLines(
      lines.map((l) => ({ stockItemId: l.stockItemId, ledgerId: L.purchase, amount: l.amount })),
      party.seed.state,
      purchaseTaxes,
      1,
    );
    const ref = `${party.seed.name.slice(0, 2).toUpperCase()}/${String(int(100, 9999))}`;
    const number = nextNo('Purchase');
    emit('Purchase', date, {
      number,
      reference: ref,
      referenceDate: addDays(date, -int(0, 3)),
      mode: 'item-invoice',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      narration: `Being ${wantFabric ? 'fabric' : 'trims'} purchased vide bill ${ref}.`,
      ledgerEntries: [
        line(party.id, -t.total, {
          billAllocations: [{ type: 'new', name: ref, amount: -t.total, creditDays: 30 }],
        }),
        line(L.purchase, t.subtotal),
        ...t.taxes,
      ],
      inventoryEntries: lines,
    });
    purchases.push({ number, ref, party: party.id, lines, date, total: t.total });
    billsOf.get(party.id)!.push({ name: ref, date, due: t.total });
    return true;
  };

  /** Settle a party's oldest bills (at least `minAge` days old). Returns allocations (positive amounts). */
  const settle = (partyId: string, date: string, minAge: number): { name: string; amount: number }[] => {
    const open = (billsOf.get(partyId) ?? []).filter((b) => b.due > 0 && daysBetween(b.date, date) >= minAge);
    if (!open.length) return [];
    const out: { name: string; amount: number }[] = [];
    const n = Math.min(open.length, int(1, 3));
    for (let k = 0; k < n; k++) {
      const b = open[k]!;
      const partial = k === n - 1 && rnd() < 0.2 && b.due > 20000;
      const amount = partial ? round2(Math.floor((b.due * between(0.4, 0.7)) / 1000) * 1000) : b.due;
      b.due = round2(b.due - amount);
      out.push({ name: b.name, amount });
    }
    // Forget fully settled bills (keeps big generated datasets fast).
    billsOf.set(
      partyId,
      (billsOf.get(partyId) ?? []).filter((b) => b.due > 0),
    );
    return out;
  };

  const receipt = (date: string): boolean => {
    const candidates = debtors.filter((d) =>
      (billsOf.get(d.id) ?? []).some((b) => b.due > 0 && daysBetween(b.date, date) >= 10),
    );
    if (!candidates.length) return false;
    const party = pick(candidates);
    const allocs = settle(party.id, date, 10);
    const total = round2(allocs.reduce((s, a) => s + a.amount, 0));
    const bank = rnd() < 0.6 ? L.hdfc : L.sbi;
    const neft = rnd() < 0.6;
    emit('Receipt', date, {
      mode: 'single-entry',
      partyLedgerId: bank,
      narration: `Received from ${party.seed.name} ${neft ? 'by NEFT' : 'by cheque'} against ${allocs.map((a) => a.name).join(', ')}.`,
      ledgerEntries: [
        line(party.id, -total, {
          billAllocations: allocs.map((a): BillAllocation => ({
            type: 'agst',
            name: a.name,
            amount: -a.amount,
          })),
        }),
        line(bank, total, {
          transactionType: neft ? 'e-fund-transfer' : 'cheque',
          instrumentNo: neft ? `UTR${int(100000000, 999999999)}` : String(int(100000, 999999)),
          instrumentDate: date,
          bankDate: rnd() < 0.85 ? addDays(date, int(0, 3)) : null,
        }),
      ],
      inventoryEntries: [],
    });
    return true;
  };

  const partyPayment = (date: string): boolean => {
    const candidates = creditors.filter((c) =>
      (billsOf.get(c.id) ?? []).some((b) => b.due > 0 && daysBetween(b.date, date) >= 15),
    );
    if (!candidates.length) return false;
    const party = pick(candidates);
    const allocs = settle(party.id, date, 15);
    const total = round2(allocs.reduce((s, a) => s + a.amount, 0));
    const bank = rnd() < 0.6 ? L.hdfc : L.sbi;
    emit('Payment', date, {
      mode: 'single-entry',
      partyLedgerId: bank,
      narration: `Paid to ${party.seed.name} by NEFT against ${allocs.map((a) => a.name).join(', ')}.`,
      ledgerEntries: [
        line(party.id, total, {
          billAllocations: allocs.map((a): BillAllocation => ({
            type: 'agst',
            name: a.name,
            amount: a.amount,
          })),
        }),
        line(bank, -total, {
          transactionType: 'e-fund-transfer',
          instrumentNo: `UTR${int(100000000, 999999999)}`,
          instrumentDate: date,
          bankDate: rnd() < 0.85 ? addDays(date, int(0, 2)) : null,
        }),
      ],
      inventoryEntries: [],
    });
    return true;
  };

  type Expense = { ledger: string; from: 'bank' | 'cash'; lo: number; hi: number; text: string };
  /** Paid once a month (first entries of each month). */
  const MONTHLY: Expense[] = [
    { ledger: L.rent, from: 'bank', lo: 35000, hi: 35000, text: 'Being factory and showroom rent paid.' },
    { ledger: L.salaries, from: 'bank', lo: 70000, hi: 90000, text: 'Being office staff salaries paid.' },
    { ledger: L.wages, from: 'bank', lo: 160000, hi: 210000, text: 'Being factory wages paid.' },
    {
      ledger: L.electricity,
      from: 'bank',
      lo: 18000,
      hi: 36000,
      text: 'Being electricity bill paid to MSEDCL.',
    },
  ];
  /** Petty, irregular expenses. */
  const VARIABLE: Expense[] = [
    {
      ledger: L.telephone,
      from: 'bank',
      lo: 1800,
      hi: 3500,
      text: 'Being telephone and internet charges paid.',
    },
    { ledger: L.printing, from: 'cash', lo: 600, hi: 4200, text: 'Being stationery purchased.' },
    { ledger: L.office, from: 'cash', lo: 400, hi: 5200, text: 'Being sundry office expenses paid.' },
    { ledger: L.freightIn, from: 'cash', lo: 1200, hi: 6500, text: 'Being cartage on fabric paid.' },
    { ledger: L.bankCharges, from: 'bank', lo: 118, hi: 590, text: 'Being bank charges debited.' },
  ];
  let expenseTurn = 0;
  const expensePayment = (date: string, fixed?: Expense): boolean => {
    const e = fixed ?? VARIABLE[expenseTurn++ % VARIABLE.length]!;
    const amount = e.lo === e.hi ? e.lo : Math.round(between(e.lo, e.hi));
    const account =
      e.from === 'cash' ? L.cash : e.ledger === L.bankCharges ? L.hdfc : rnd() < 0.55 ? L.hdfc : L.sbi;
    emit('Payment', date, {
      mode: 'single-entry',
      partyLedgerId: account,
      narration: e.text,
      ledgerEntries: [
        line(e.ledger, amount),
        line(
          account,
          -amount,
          account === L.cash
            ? {}
            : { transactionType: 'e-fund-transfer', instrumentDate: date, bankDate: date },
        ),
      ],
      inventoryEntries: [],
    });
    return true;
  };

  const contra = (date: string): boolean => {
    const withdraw = rnd() < 0.6;
    const amount = withdraw ? int(1, 4) * 10000 : int(1, 3) * 10000;
    const from = withdraw ? L.hdfc : L.cash;
    const to = withdraw ? L.cash : L.sbi;
    emit('Contra', date, {
      mode: 'single-entry',
      partyLedgerId: from,
      narration: withdraw ? 'Being cash withdrawn for office use.' : 'Being cash deposited into bank.',
      ledgerEntries: [
        line(
          to,
          amount,
          to === L.cash ? {} : { transactionType: 'cash', instrumentDate: date, bankDate: addDays(date, 1) },
        ),
        line(
          from,
          -amount,
          from === L.cash
            ? {}
            : {
                transactionType: 'cheque',
                instrumentNo: String(int(100000, 999999)),
                instrumentDate: date,
                bankDate: date,
              },
        ),
      ],
      inventoryEntries: [],
    });
    return true;
  };

  let journalTurn = 0;
  const journal = (date: string): boolean => {
    const turn = journalTurn++ % 3;
    if (turn === 0) {
      const amount = Math.round(between(4000, 18000));
      const no = `SL/${int(1000, 9999)}`;
      emit('Journal', date, {
        mode: 'double-entry',
        narration: `Being freight outward bill ${no} of Swift Logistics booked.`,
        ledgerEntries: [
          line(L.freightOut, amount),
          line(transporter.id, -amount, {
            billAllocations: [{ type: 'new', name: no, amount: -amount, creditDays: 15 }],
          }),
        ],
        inventoryEntries: [],
      });
      billsOf.get(transporter.id)!.push({ name: no, date, due: amount });
    } else if (turn === 1) {
      const amount = Math.round(between(25000, 90000));
      const no = `RSW/${int(100, 999)}`;
      emit('Journal', date, {
        mode: 'double-entry',
        narration: `Being stitching job work bill ${no} of Raj Stitching Works booked.`,
        ledgerEntries: [
          line(L.jobWork, amount),
          line(jobWorker.id, -amount, {
            billAllocations: [{ type: 'new', name: no, amount: -amount, creditDays: 30 }],
          }),
        ],
        inventoryEntries: [],
      });
      billsOf.get(jobWorker.id)!.push({ name: no, date, due: amount });
    } else {
      const amount = Math.round(between(12000, 22000));
      emit('Journal', date, {
        mode: 'double-entry',
        narration: 'Being depreciation on plant & machinery provided.',
        ledgerEntries: [line(L.depreciation, amount), line(L.plant, -amount)],
        inventoryEntries: [],
      });
    }
    return true;
  };

  /** Stock Journal: consume fabric + trims, produce finished goods. */
  const manufacture = (date: string): boolean => {
    const count = int(2, 3);
    const chosen = new Set<ItemInfo>();
    const consumed = new Map<ItemInfo, number>();
    const produced: { item: ItemInfo; qty: number }[] = [];
    for (let k = 0; k < count * 4 && chosen.size < count; k++) {
      const it = pick(finished);
      if (chosen.has(it)) continue;
      const bom = it.seed.bom!;
      let qty = int(4, 10) * 100;
      // Scale down to what the materials allow.
      const need = (name: string, per: number) => {
        const m = itemByName.get(name)!;
        const have = qtyAt(m.id, m.godown) - (consumed.get(m) ?? 0);
        return Math.floor(have / per);
      };
      qty = Math.min(qty, need(bom.fabric, bom.perPiece), ...bom.trims.map(([n, per]) => need(n, per)));
      qty = Math.floor(qty / 50) * 50;
      if (qty < 50) continue;
      chosen.add(it);
      produced.push({ item: it, qty });
      for (const [name, per] of [[bom.fabric, bom.perPiece] as [string, number], ...bom.trims]) {
        const m = itemByName.get(name)!;
        consumed.set(m, roundTo((consumed.get(m) ?? 0) + qty * per, m.decimals));
      }
    }
    if (!produced.length) return false;
    const lines: InventoryEntry[] = [];
    for (const [m, qty] of consumed) {
      const q = roundTo(Math.ceil(qty * 10 ** m.decimals) / 10 ** m.decimals, m.decimals);
      if (q <= 0) continue;
      lines.push(invLine(m, m.godown, q, m.seed.cost, false, null));
      move(m, m.godown, -q);
    }
    for (const p of produced) {
      lines.push(invLine(p.item, mainGodown, p.qty, p.item.seed.cost, true, null));
      move(p.item, mainGodown, p.qty);
    }
    emit('Stock Journal', date, {
      mode: 'inventory',
      narration: `Being production of ${produced.map((p) => `${p.qty} ${p.item.seed.name}`).join(', ')}.`,
      ledgerEntries: [],
      inventoryEntries: lines,
    });
    return true;
  };

  const transfer = (date: string): boolean => {
    const options = finished.filter((i) => qtyAt(i.id, mainGodown) >= 100);
    if (!options.length) return false;
    const lines: InventoryEntry[] = [];
    const chosen = new Set<ItemInfo>();
    for (let k = 0; k < 6 && chosen.size < 2; k++) {
      const it = pick(options);
      if (chosen.has(it)) continue;
      chosen.add(it);
      const qty = Math.min(qtyAt(it.id, mainGodown), int(3, 10) * 10);
      lines.push(invLine(it, mainGodown, qty, it.seed.cost, false, null));
      lines.push(invLine(it, showroom, qty, it.seed.cost, true, null));
      move(it, mainGodown, -qty);
      move(it, showroom, qty);
    }
    emit('Stock Journal', date, {
      mode: 'inventory',
      narration: 'Being finished goods transferred to the Showroom.',
      ledgerEntries: [],
      inventoryEntries: lines,
    });
    return true;
  };

  const creditNote = (date: string): boolean => {
    let original: (typeof sales)[number] | undefined;
    for (let k = sales.length - 1; k >= 0 && k >= sales.length - 40; k--) {
      const s = sales[k]!;
      const bill = billsOf.get(s.party)!.find((b) => b.name === s.number);
      if (daysBetween(s.date, date) >= 3 && bill && bill.due >= s.total * 0.25) {
        original = s;
        break;
      }
    }
    if (!original) return false;
    const party = debtors.find((d) => d.id === original.party)!;
    const src = original.lines[0]!;
    const item = items.find((i) => i.id === src.stockItemId)!;
    const qty = Math.max(1, Math.floor(src.qty * between(0.05, 0.2)));
    const returned = [invLine(item, mainGodown, qty, src.rate, true, L.sales)];
    move(item, mainGodown, qty);
    const t = taxLines(
      [{ stockItemId: item.id, ledgerId: L.sales, amount: returned[0]!.amount }],
      party.seed.state,
      salesTaxes,
      1,
    );
    const bill = billsOf.get(party.id)!.find((b) => b.name === original.number);
    if (bill) bill.due = round2(bill.due - t.total);
    emit('Credit Note', date, {
      mode: 'item-invoice',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      reference: original.number,
      referenceDate: original.date,
      narration: `Being goods returned (defective stitching) against invoice ${original.number}.`,
      ledgerEntries: [
        line(party.id, -t.total, {
          billAllocations: [{ type: 'agst', name: original.number, amount: -t.total }],
        }),
        line(L.sales, t.subtotal),
        ...t.taxes,
      ],
      inventoryEntries: returned,
    });
    return true;
  };

  const debitNote = (date: string): boolean => {
    let original: (typeof purchases)[number] | undefined;
    for (let k = purchases.length - 1; k >= 0 && k >= purchases.length - 40; k--) {
      const p = purchases[k]!;
      const bill = billsOf.get(p.party)!.find((b) => b.name === p.ref);
      if (daysBetween(p.date, date) >= 3 && bill && bill.due >= p.total * 0.15) {
        original = p;
        break;
      }
    }
    if (!original) return false;
    const party = creditors.find((c) => c.id === original.party)!;
    const src = original.lines[0]!;
    const item = items.find((i) => i.id === src.stockItemId)!;
    const qty = roundTo(Math.max(1, src.qty * between(0.03, 0.1)), item.decimals);
    if (qtyAt(item.id, item.godown) < qty) return false;
    const returned = [invLine(item, item.godown, qty, src.rate, false, L.purchase)];
    move(item, item.godown, -qty);
    const t = taxLines(
      [{ stockItemId: item.id, ledgerId: L.purchase, amount: returned[0]!.amount }],
      party.seed.state,
      purchaseTaxes,
      -1,
    );
    const bill = billsOf.get(party.id)!.find((b) => b.name === original.ref);
    if (bill) bill.due = round2(bill.due - t.total);
    emit('Debit Note', date, {
      mode: 'item-invoice',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      reference: original.ref,
      referenceDate: original.date,
      narration: `Being material returned (shade variation) against bill ${original.ref}.`,
      ledgerEntries: [
        line(party.id, t.total, { billAllocations: [{ type: 'agst', name: original.ref, amount: t.total }] }),
        line(L.purchase, -t.subtotal),
        ...t.taxes,
      ],
      inventoryEntries: returned,
    });
    return true;
  };

  const deliveryNote = (date: string): boolean => {
    const sold = sellLines();
    if (!sold) return false;
    const party = pick(debtors);
    for (const l of sold)
      move(
        items.find((i) => i.id === l.stockItemId)!,
        l.godownId!,
        -l.qty,
      );
    const number = nextNo('Delivery Note');
    emit('Delivery Note', date, {
      number,
      mode: 'inventory',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      narration: 'Being goods dispatched; invoice to follow.',
      ledgerEntries: [],
      inventoryEntries: sold.map((l) => ({ ...l, ledgerId: null })),
    });
    pendingDn.push({ party, number, lines: sold });
    return true;
  };

  const order = (date: string, base: 'Sales Order' | 'Purchase Order'): boolean => {
    const isSale = base === 'Sales Order';
    const party = isSale ? pick(debtors) : pick(fabricSuppliers);
    const pool = isSale ? finished : fabrics;
    const number = nextNo(base);
    const lines: InventoryEntry[] = [];
    const chosen = new Set<ItemInfo>();
    while (chosen.size < 2) {
      const it = pick(pool);
      if (chosen.has(it)) continue;
      chosen.add(it);
      const qty = isSale ? int(5, 30) * 10 : int(5, 20) * 100;
      const rate = isSale ? it.seed.price! : it.seed.cost;
      lines.push(
        invLine(it, isSale ? mainGodown : it.godown, qty, rate, !isSale, isSale ? L.sales : L.purchase, {
          orderNo: number,
          dueOn: addDays(date, 21),
        }),
      );
    }
    emit(base, date, {
      number,
      mode: 'inventory',
      partyLedgerId: party.id,
      party: partyBlock(party.seed),
      narration: isSale ? `Order received from ${party.seed.name}.` : `Order placed with ${party.seed.name}.`,
      ledgerEntries: [],
      inventoryEntries: lines,
    });
    return true;
  };

  const physical = (date: string): boolean => {
    const options = trims.filter((t) => qtyAt(t.id, mainGodown) > 20);
    if (!options.length) return false;
    const lines: InventoryEntry[] = [];
    const chosen = new Set<ItemInfo>();
    for (let k = 0; k < 6 && chosen.size < 2; k++) {
      const it = pick(options);
      if (chosen.has(it)) continue;
      chosen.add(it);
      const have = qtyAt(it.id, mainGodown);
      const counted = roundTo(
        Math.floor(have * between(0.97, 0.995) * 10 ** it.decimals) / 10 ** it.decimals,
        it.decimals,
      );
      lines.push(invLine(it, mainGodown, counted, it.seed.cost, true, null));
      stock.set(sk(it.id, mainGodown), counted);
    }
    emit('Physical Stock', date, {
      mode: 'inventory',
      narration: 'Being physical verification of trims at Main Location.',
      ledgerEntries: [],
      inventoryEntries: lines,
    });
    return true;
  };

  /* ---- schedule ---- */
  const total = Math.max(0, Math.floor(opts.vouchers));
  // Entries run to the end of the year, or only up to `until` (e.g. today) when given.
  const lastDay = opts.until && opts.until >= fyStart && opts.until < fyLast ? opts.until : fyLast;
  const days = daysBetween(fyStart, lastDay) + 1;
  const cycle: Slot[] = CYCLE.flatMap(([s, n]) => Array<Slot>(n).fill(s));
  let queue: Slot[] = [];
  const nextSlot = (): Slot => {
    if (!queue.length) {
      queue = [...cycle];
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [queue[i], queue[j]] = [queue[j]!, queue[i]!];
      }
    }
    return queue.shift()!;
  };

  const run = (slot: Slot, date: string): boolean => {
    switch (slot) {
      case 'S': {
        const dn = pendingDn.shift();
        return salesInvoice(date, dn) || manufacture(date) || purchaseInvoice(date, 'fabric');
      }
      case 'P':
        return purchaseInvoice(date);
      case 'R':
        return receipt(date) || expensePayment(date);
      case 'PP':
        return partyPayment(date) || expensePayment(date);
      case 'PE':
        return expensePayment(date);
      case 'C':
        return contra(date);
      case 'J':
        return journal(date);
      case 'MFG':
        return manufacture(date) || purchaseInvoice(date, 'fabric');
      case 'TRF':
        return transfer(date) || manufacture(date) || journal(date);
      case 'CN':
        return creditNote(date) || salesInvoice(date) || receipt(date) || journal(date);
      case 'DBN':
        return debitNote(date) || purchaseInvoice(date);
      case 'DN':
        return deliveryNote(date) || manufacture(date) || purchaseInvoice(date, 'fabric');
      case 'SO':
        return order(date, 'Sales Order');
      case 'PO':
        return order(date, 'Purchase Order');
      case 'PHY':
        return physical(date) || purchaseInvoice(date, 'trims');
    }
  };

  // Monthly overheads come first in each month (only when there is room for them).
  const monthly: Expense[] = [];
  let month = '';
  for (let i = 0; i < total; i++) {
    let date = addDays(fyStart, Math.floor((i * days) / total));
    if (date > lastDay) date = lastDay;
    if (total >= 120 && date.slice(0, 7) !== month) {
      month = date.slice(0, 7);
      monthly.push(...MONTHLY);
    }
    const fixed = monthly.shift();
    if (fixed) expensePayment(date, fixed);
    else if (!run(nextSlot(), date)) expensePayment(date);
  }

  return records;
}
