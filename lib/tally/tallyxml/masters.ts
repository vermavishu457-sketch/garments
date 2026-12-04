/**
 * Tally master objects (GROUP, LEDGER, VOUCHERTYPE, UNIT, GODOWN, STOCKGROUP,
 * STOCKCATEGORY, STOCKITEM, COSTCATEGORY, COSTCENTRE, CURRENCY) ⇄ our records.
 *
 * Each spec reads a Tally-level view `T` of the element (names, Tally signs and
 * formats), converts it to our data (`toModel`) and back (`fromModel`), so export
 * can compare the two views field by field and patch only what changed.
 */
import { round2 } from '../format';
import type {
  BankDetails,
  CostCategory,
  CostCentre,
  Currency,
  GroupNature,
  GstDutyHead,
  GstRegistrationType,
  Group,
  KindData,
  Ledger,
  StockCategory,
  StockItem,
  Taxability,
  TaxType,
  VoucherBase,
  VoucherType,
} from '../types';
import { VOUCHER_TYPE_SEEDS } from '../defaults';
import {
  F,
  type Field,
  type T,
  type WriteCtx,
  appendGenerated,
  fieldEq,
  genFields,
  readField,
  readFields,
  readNames,
} from './fields';
import { type GNode, type XNode, at, attr, child, children, removeChild, setText, textOf } from './xml';
import * as V from './values';

export type MasterKind =
  | 'group'
  | 'ledger'
  | 'voucherType'
  | 'unit'
  | 'godown'
  | 'stockGroup'
  | 'stockCategory'
  | 'stockItem'
  | 'costCategory'
  | 'costCentre'
  | 'currency';

/** Name → id lookups used while importing (auto-creating what is missing). */
export interface Resolve {
  group(name: string): string | null;
  ledger(name: string): string | null;
  unit(name: string): string | null;
  godown(name: string): string | null;
  stockGroup(name: string): string | null;
  stockCategory(name: string): string | null;
  costCategory(name: string): string | null;
  costCentre(name: string): string | null;
  voucherTypeBase(name: string): VoucherBase | null;
  /** Currency id of a currency symbol (ledger CURRENCYNAME); null for the base currency / unknown. (forex) */
  currency?(name: string): string | null;
}

/** id → Tally name lookups used while exporting. */
export interface Names {
  group(id: string | null | undefined): string;
  ledger(id: string | null | undefined): string;
  unit(id: string | null | undefined): string;
  unitDecimals(id: string | null | undefined): number;
  godown(id: string | null | undefined): string;
  stockGroup(id: string | null | undefined): string;
  stockCategory(id: string | null | undefined): string;
  stockItem(id: string | null | undefined): string;
  costCategory(id: string | null | undefined): string;
  costCentre(id: string | null | undefined): string;
  voucherType(id: string | null | undefined): string;
  /** Nature of a group's primary group. */
  groupNature(id: string | null | undefined): GroupNature | undefined;
  /** Category name of a cost centre. */
  costCentreCategory?(id: string): string;
  /** Base unit id of a stock item. */
  itemUnitId?(id: string): string | null;
  /** Symbol of a currency ('' when unknown). (forex) */
  currency?(id: string): string;
}

export interface MasterSpec<K extends MasterKind = MasterKind> {
  kind: K;
  tag: string;
  fields: Field[];
  read(el: XNode): T;
  toModel(t: T, r: Resolve, prev: KindData[K] | undefined): KindData[K];
  fromModel(d: KindData[K], n: Names): T;
  /** Lists / nested structures not covered by `fields`. */
  patchExtra?(el: XNode, oldT: T, newT: T, ctx: WriteCtx): void;
  genExtra?(t: T): GNode[];
}

const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => Number(v || 0);
const b = (v: unknown) => Boolean(v);
const opt = (v: string | undefined) => (v ? v : undefined);

function baseRead(el: XNode, fields: Field[]): T {
  const { name, aliases } = readNames(el);
  const t: T = { name, aliases, reservedName: V.clean(attr(el, 'RESERVEDNAME')) };
  return readFields(el, fields, t);
}

/* ------------------------------------------------------------- GST details -- */

interface TGst {
  hsn: string;
  rate: number;
  taxability: string;
}

// TallyPrime writes "CGST", "SGST/UTGST", "IGST"; Tally.ERP 9 "Central Tax", "State Tax", "Integrated Tax".
const RATE_HEADS: Record<string, number> = {
  'integrated tax': 1,
  igst: 1,
  'central tax': 0.5,
  cgst: 0.5,
  'state tax': 0.5,
  sgst: 0.5,
  'ut tax': 0.5,
  utgst: 0.5,
  'sgst/utgst': 0.5,
  'state tax/ut tax': 0.5,
};

function lastGstDetails(el: XNode): XNode | undefined {
  const list = children(el, 'GSTDETAILS.LIST');
  return list[list.length - 1];
}

function readGst(el: XNode): TGst {
  const d = lastGstDetails(el);
  const hsn =
    V.clean(textOf(d ? child(d, 'HSNCODE') : undefined)) ||
    V.clean(textOf(at(el, 'HSNDETAILS.LIST/HSNCODE')));
  let rate = 0;
  if (d) {
    for (const sw of children(d, 'STATEWISEDETAILS.LIST')) {
      for (const rd of children(sw, 'RATEDETAILS.LIST')) {
        const head = V.clean(textOf(child(rd, 'GSTRATEDUTYHEAD'))).toLowerCase();
        const r = V.parseTallyNumber(textOf(child(rd, 'GSTRATE')));
        if ((head === 'integrated tax' || head === 'igst') && r) rate = r;
      }
    }
    if (!rate)
      rate =
        V.parseTallyNumber(textOf(child(d, 'IGSTRATE'))) ||
        V.parseTallyNumber(textOf(child(d, 'INTEGRATEDTAXRATE')));
  }
  const taxability = V.clean(textOf(d ? child(d, 'TAXABILITY') : undefined));
  return { hsn, rate, taxability };
}

function gstEq(a: unknown, c: unknown): boolean {
  const x = a as TGst;
  const y = c as TGst;
  return (
    x.hsn.trim() === y.hsn.trim() &&
    round2(x.rate) === round2(y.rate) &&
    taxabilityOf(x.taxability) === taxabilityOf(y.taxability)
  );
}

function gstNode(g: TGst): GNode {
  const half = round2(g.rate / 2);
  const rd = (head: string, rate: number): GNode => ({
    tag: 'RATEDETAILS.LIST',
    children: [
      { tag: 'GSTRATEDUTYHEAD', text: head },
      { tag: 'GSTRATEVALUATIONTYPE', text: 'Based on Value' },
      { tag: 'GSTRATE', text: V.fmtTallyNumber(rate) },
    ],
  });
  return {
    tag: 'GSTDETAILS.LIST',
    children: [
      { tag: 'APPLICABLEFROM', text: '20170701' },
      { tag: 'CALCULATIONTYPE', text: 'On Value' },
      g.hsn ? { tag: 'HSNCODE', text: g.hsn } : null,
      { tag: 'TAXABILITY', text: g.taxability || 'Taxable' },
      {
        tag: 'STATEWISEDETAILS.LIST',
        children: [
          { tag: 'STATENAME', text: '\u0004 Any' },
          rd('Central Tax', half),
          rd('State Tax', half),
          rd('Integrated Tax', g.rate),
          rd('Cess', 0),
        ],
      },
    ],
  };
}

function writeGst(el: XNode, g: TGst, ctx: WriteCtx): void {
  const d = lastGstDetails(el);
  if (!d) {
    if (!g.hsn && !g.rate && !g.taxability) return;
    appendGenerated(el, gstNode(g), ctx);
    return;
  }
  const hsnEl = child(d, 'HSNCODE') ?? at(el, 'HSNDETAILS.LIST/HSNCODE');
  if (hsnEl) {
    if (V.clean(textOf(hsnEl)) !== g.hsn) setText(hsnEl, g.hsn);
  } else if (g.hsn) appendGenerated(d, { tag: 'HSNCODE', text: g.hsn }, ctx);
  const tx = child(d, 'TAXABILITY');
  if (taxabilityOf(V.clean(textOf(tx))) !== taxabilityOf(g.taxability) && g.taxability) {
    if (tx) setText(tx, g.taxability);
    else appendGenerated(d, { tag: 'TAXABILITY', text: g.taxability }, ctx);
  }
  let wroteRate = false;
  for (const sw of children(d, 'STATEWISEDETAILS.LIST')) {
    for (const rd of children(sw, 'RATEDETAILS.LIST')) {
      const head = V.clean(textOf(child(rd, 'GSTRATEDUTYHEAD'))).toLowerCase();
      const factor = RATE_HEADS[head];
      if (factor === undefined) continue;
      const want = round2(g.rate * factor);
      const r = child(rd, 'GSTRATE');
      if (r) {
        if (round2(V.parseTallyNumber(textOf(r))) !== want) setText(r, V.fmtTallyNumber(want));
      } else appendGenerated(rd, { tag: 'GSTRATE', text: V.fmtTallyNumber(want) }, ctx);
      wroteRate = true;
    }
  }
  if (!wroteRate && g.rate) {
    const igst = child(d, 'IGSTRATE');
    if (igst) setText(igst, V.fmtTallyNumber(g.rate));
    else {
      const half = round2(g.rate / 2);
      appendGenerated(
        d,
        {
          tag: 'STATEWISEDETAILS.LIST',
          children: [
            { tag: 'STATENAME', text: '\u0004 Any' },
            ...(
              [
                ['Central Tax', half],
                ['State Tax', half],
                ['Integrated Tax', g.rate],
              ] as const
            ).map(([head, rate]) => ({
              tag: 'RATEDETAILS.LIST',
              children: [
                { tag: 'GSTRATEDUTYHEAD', text: head },
                { tag: 'GSTRATEVALUATIONTYPE', text: 'Based on Value' },
                { tag: 'GSTRATE', text: V.fmtTallyNumber(rate) },
              ],
            })),
          ],
        },
        ctx,
      );
    }
  }
}

const gstField = F('gst', 'GSTDETAILS.LIST', 'raw', {
  gen: false,
  get: readGst,
  eq: gstEq,
  set: (el, v, _t, ctx) => writeGst(el, v as TGst, ctx),
});

/** "&#4; Applicable" / "Applicable" / "Not Applicable". */
const gstApplicableField = F('gstApplicable', 'GSTAPPLICABLE', 'raw', {
  get: (el) => {
    const raw = textOf(child(el, 'GSTAPPLICABLE'))
      .replace(/\u0004/g, '')
      .trim();
    if (!raw) return undefined;
    return /^applicable$/i.test(raw);
  },
  eq: (a, c) => (a === undefined || c === undefined ? a === c || !a === !c : a === c),
  fmt: (v) => (v ? '\u0004 Applicable' : '\u0004 Not Applicable'),
});

export function taxabilityOf(v: string | undefined): Taxability | undefined {
  const t = (v ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!t) return undefined;
  if (t.startsWith('taxable')) return 'taxable';
  if (t.startsWith('exempt')) return 'exempt';
  if (t.startsWith('nil')) return 'nil-rated';
  if (t.startsWith('nongst')) return 'non-gst';
  return undefined;
}

export function taxabilityText(v: Taxability | undefined): string {
  switch (v) {
    case 'taxable':
      return 'Taxable';
    case 'exempt':
      return 'Exempt';
    case 'nil-rated':
      return 'Nil Rated';
    case 'non-gst':
      return 'Non-GST';
    default:
      return '';
  }
}

export function gstRegTypeOf(v: string | undefined): GstRegistrationType | undefined {
  const t = (v ?? '').toLowerCase();
  if (!t.trim()) return undefined;
  if (t.includes('composition')) return 'composition';
  if (t.includes('sez')) return 'sez';
  if (t.includes('unregistered')) return 'unregistered';
  if (t.includes('consumer')) return 'consumer';
  if (t.includes('overseas') || t.includes('export')) return 'overseas';
  if (t.includes('regular')) return 'regular';
  return undefined;
}

export function gstRegTypeText(v: GstRegistrationType | undefined): string {
  switch (v) {
    case 'regular':
      return 'Regular';
    case 'composition':
      return 'Composition';
    case 'unregistered':
      return 'Unregistered';
    case 'consumer':
      return 'Consumer';
    case 'sez':
      return 'Regular - SEZ';
    case 'overseas':
      return 'Overseas';
    default:
      return '';
  }
}

const regTypeEq = (a: unknown, c: unknown) => gstRegTypeOf(s(a)) === gstRegTypeOf(s(c));

/* ----------------------------------------------------------------- GROUP --- */

const ALLOC: Record<string, Group['purchaseAllocation']> = {
  'not applicable': 'not-applicable',
  'appropriate by qty': 'appropriate-by-qty',
  'appropriate by value': 'appropriate-by-value',
};
const ALLOC_TEXT: Record<string, string> = {
  'not-applicable': 'Not Applicable',
  'appropriate-by-qty': 'Appropriate by Qty',
  'appropriate-by-value': 'Appropriate by Value',
};

const groupSpec: MasterSpec<'group'> = {
  kind: 'group',
  tag: 'GROUP',
  fields: [
    F('parent', 'PARENT', 'ref', { always: true }),
    F('isSubLedger', 'ISSUBLEDGER', 'bool', { always: true }),
    F('isRevenue', 'ISREVENUE', 'bool', { always: true }),
    F('deemedPositive', 'ISDEEMEDPOSITIVE', 'bool', { always: true }),
    F('affectsGP', 'AFFECTSGROSSPROFIT', 'bool', { always: true }),
    F('nett', 'TRACKNEGATIVEBALANCES', 'bool'),
    F('calc', 'BASICGROUPISCALCULABLE', 'bool'),
    F('alloc', 'ADDLALLOCTYPE', 'text', {
      eq: (a, c) => (ALLOC[s(a).toLowerCase()] ?? '') === (ALLOC[s(c).toLowerCase()] ?? ''),
    }),
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    const nature: GroupNature = b(t.isRevenue)
      ? b(t.deemedPositive)
        ? 'expenses'
        : 'income'
      : b(t.deemedPositive)
        ? 'assets'
        : 'liabilities';
    if (prev?.reserved) return { ...prev, isSubLedger: b(t.isSubLedger), nettBalances: b(t.nett) };
    return {
      ...prev,
      name: s(t.name),
      alias: opt((t.aliases as string[])[0]),
      parentId: t.parent ? r.group(s(t.parent)) : null,
      nature,
      affectsGrossProfit: b(t.affectsGP),
      isSubLedger: b(t.isSubLedger),
      nettBalances: b(t.nett),
      usedForCalculation: b(t.calc),
      purchaseAllocation: ALLOC[s(t.alloc).toLowerCase()],
    };
  },
  fromModel(d, nm) {
    const nature = d.parentId ? (nm.groupNature(d.parentId) ?? d.nature) : d.nature;
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: d.reserved ? (d.tally?.name ?? d.name) : '',
      parent: nm.group(d.parentId),
      isSubLedger: d.isSubLedger,
      isRevenue: nature === 'income' || nature === 'expenses',
      deemedPositive: nature === 'assets' || nature === 'expenses',
      affectsGP: d.affectsGrossProfit,
      nett: d.nettBalances,
      calc: d.usedForCalculation,
      alloc: d.purchaseAllocation ? ALLOC_TEXT[d.purchaseAllocation] : '',
    };
  },
};

/* ---------------------------------------------------------------- LEDGER --- */

interface TBill {
  name: string;
  date: string;
  amount: number;
  creditPeriod: number;
}

function readOpeningBills(el: XNode): TBill[] {
  return children(el, 'BILLALLOCATIONS.LIST')
    .map((bEl) => ({
      name: textOf(child(bEl, 'NAME')).trim(),
      date: V.parseTallyDate(textOf(child(bEl, 'BILLDATE'))),
      amount: V.parseTallyAmount(textOf(child(bEl, 'OPENINGBALANCE')) || textOf(child(bEl, 'AMOUNT'))),
      creditPeriod: V.parseDays(textOf(child(bEl, 'BILLCREDITPERIOD'))) ?? 0,
    }))
    .filter((x) => x.name);
}

function billsKey(v: unknown): string {
  return (v as TBill[])
    .map((x) => `${x.name}|${x.date}|${round2(x.amount)}|${x.creditPeriod || 0}`)
    .join(';');
}

function billNode(x: TBill): GNode {
  return {
    tag: 'BILLALLOCATIONS.LIST',
    children: [
      { tag: 'NAME', text: x.name },
      x.date ? { tag: 'BILLDATE', text: V.fmtTallyDate(x.date) } : null,
      x.creditPeriod ? { tag: 'BILLCREDITPERIOD', text: `${x.creditPeriod} Days` } : null,
      { tag: 'ISADVANCE', text: 'No' },
      { tag: 'OPENINGBALANCE', text: V.fmtTallyAmount(x.amount) },
    ],
  };
}

const billsField = F('bills', 'BILLALLOCATIONS.LIST', 'raw', {
  gen: false,
  get: readOpeningBills,
  eq: (a, c) => billsKey(a) === billsKey(c),
  set: (el, v, _t, ctx) => {
    for (const old of children(el, 'BILLALLOCATIONS.LIST')) removeChild(el, old);
    for (const x of v as TBill[]) appendGenerated(el, billNode(x), ctx);
  },
});

const DUTY: Record<string, GstDutyHead> = {
  'central tax': 'CGST',
  cgst: 'CGST',
  'state tax': 'SGST',
  'ut tax': 'SGST',
  sgst: 'SGST',
  utgst: 'SGST',
  'sgst/utgst': 'SGST',
  'state tax/ut tax': 'SGST',
  'integrated tax': 'IGST',
  igst: 'IGST',
  cess: 'Cess',
};
const taxTypeKey = (v: unknown): string => {
  const x = s(v).trim().toLowerCase();
  return x === 'others' ? '' : x;
};
const DUTY_TEXT: Record<GstDutyHead, string> = {
  CGST: 'Central Tax',
  SGST: 'State Tax',
  IGST: 'Integrated Tax',
  Cess: 'Cess',
};

const ledgerFields: Field[] = [
  F('parent', 'PARENT', 'ref', { always: true }),
  F('mailingName', ['MAILINGNAME.LIST/MAILINGNAME', 'LEDMAILINGDETAILS.LIST/MAILINGNAME'], 'text', {
    get: (el) =>
      V.clean(textOf(at(el, 'MAILINGNAME.LIST/MAILINGNAME') ?? at(el, 'LEDMAILINGDETAILS.LIST/MAILINGNAME'))),
    fmt: (v) => s(v),
    gen: false,
  }),
  F('address', ['ADDRESS.LIST', 'LEDMAILINGDETAILS.LIST/ADDRESS.LIST'], 'lines', { item: 'ADDRESS' }),
  F('state', ['LEDSTATENAME', 'STATENAME', 'LEDMAILINGDETAILS.LIST/STATE'], 'text'),
  F('country', ['COUNTRYNAME', 'COUNTRYOFRESIDENCE', 'LEDMAILINGDETAILS.LIST/COUNTRY'], 'text'),
  F('pincode', ['PINCODE', 'LEDMAILINGDETAILS.LIST/PINCODE'], 'text'),
  F('phone', ['LEDGERPHONE', 'LEDGERMOBILE'], 'text'),
  F('email', ['EMAIL'], 'text'),
  F('pan', ['INCOMETAXNUMBER'], 'text'),
  F('gstRegType', ['GSTREGISTRATIONTYPE', 'LEDGSTREGDETAILS.LIST/GSTREGISTRATIONTYPE'], 'text', {
    eq: regTypeEq,
  }),
  F('gstin', ['PARTYGSTIN', 'LEDGSTREGDETAILS.LIST/GSTIN'], 'text'),
  // Tally writes "Others" on every non-tax ledger; an empty type means the same.
  F('taxType', ['TAXTYPE'], 'text', { eq: (a, c) => taxTypeKey(a) === taxTypeKey(c) }),
  F('dutyHead', ['GSTDUTYHEAD'], 'text', {
    eq: (a, c) => (DUTY[s(a).toLowerCase()] ?? '') === (DUTY[s(c).toLowerCase()] ?? ''),
  }),
  F('taxRate', ['RATEOFTAXCALCULATION'], 'num'),
  F('billWise', 'ISBILLWISEON', 'bool', { always: true }),
  F('creditPeriod', 'BILLCREDITPERIOD', 'days'),
  F('costCentres', 'ISCOSTCENTRESON', 'bool', { always: true }),
  F('interest', 'ISINTERESTON', 'bool'),
  F('affectsStock', 'AFFECTSSTOCK', 'bool', { always: true }),
  F('accountHolder', 'BANKACCHOLDERNAME', 'text'),
  F('accountNo', 'BANKDETAILS', 'text'),
  F('ifsc', 'IFSCODE', 'text'),
  F('swift', 'SWIFTCODE', 'text'),
  F('bankName', ['BANKINGCONFIGBANK', 'BANKNAME'], 'text'),
  F('branch', ['BRANCHNAME', 'BANKBRANCHNAME'], 'text'),
  gstApplicableField,
  F('opening', 'OPENINGBALANCE', 'amount', { always: true }),
  // Currency of ledger (forex): the base currency (₹ / Rs. / INR) and none are the same.
  F('currencyName', 'CURRENCYNAME', 'text', { eq: (a, c) => currencyKey(a) === currencyKey(c) }),
  billsField,
  gstField,
];

/** MAILINGNAME.LIST needs a list wrapper; handled as an extra so `fields` stay flat. */
function writeMailingName(el: XNode, name: string, ctx: WriteCtx): void {
  const e = at(el, 'MAILINGNAME.LIST/MAILINGNAME') ?? at(el, 'LEDMAILINGDETAILS.LIST/MAILINGNAME');
  if (e) setText(e, name);
  else if (name)
    appendGenerated(
      el,
      {
        tag: 'MAILINGNAME.LIST',
        attrs: [['TYPE', 'String']],
        children: [{ tag: 'MAILINGNAME', text: name }],
      },
      ctx,
    );
}
ledgerFields[1]!.set = (el, v, _t, ctx) => writeMailingName(el, s(v), ctx);

const ledgerSpec: MasterSpec<'ledger'> = {
  kind: 'ledger',
  tag: 'LEDGER',
  fields: ledgerFields,
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    const gst = t.gst as TGst;
    const bank: BankDetails = {};
    if (t.accountHolder) bank.accountHolder = s(t.accountHolder);
    if (t.accountNo) bank.accountNo = s(t.accountNo);
    if (t.ifsc) bank.ifsc = s(t.ifsc);
    if (t.swift) bank.swift = s(t.swift);
    if (t.bankName) bank.bankName = s(t.bankName);
    if (t.branch) bank.branch = s(t.branch);
    const bills = (t.bills as TBill[]).map((x) => ({
      name: x.name,
      date: x.date,
      amount: round2(-x.amount),
      ...(x.creditPeriod && x.date ? { dueDate: addDaysIso(x.date, x.creditPeriod) } : {}),
    }));
    const taxType = s(t.taxType).toLowerCase() as TaxType;
    const data: Ledger = {
      ...prev,
      name: prev?.special === 'profit-loss' || prev?.reserved ? prev.name : s(t.name),
      alias: opt((t.aliases as string[])[0]),
      groupId:
        prev?.special === 'profit-loss' ? null : t.parent ? r.group(s(t.parent)) : (prev?.groupId ?? null),
      openingBalance: round2(-n(t.opening)),
      billWise: b(t.billWise),
      creditPeriodDays: n(t.creditPeriod) || undefined,
      openingBills: bills.length ? bills : undefined,
      inventoryAffected: b(t.affectsStock),
      costCentresApplicable: b(t.costCentres),
      interestApplicable: b(t.interest) || undefined,
      mailingName: opt(s(t.mailingName)),
      address: opt((t.address as string[]).join('\n')),
      state: opt(s(t.state)),
      country: opt(s(t.country)),
      pincode: opt(s(t.pincode)),
      phone: opt(s(t.phone)),
      email: opt(s(t.email)),
      pan: opt(s(t.pan)),
      gstRegistrationType: gstRegTypeOf(s(t.gstRegType)),
      gstin: opt(s(t.gstin)),
      bank: Object.keys(bank).length ? bank : undefined,
      taxType: ['gst', 'tds', 'tcs', 'others'].includes(taxType) ? taxType : undefined,
      gstDutyHead: DUTY[s(t.dutyHead).toLowerCase()],
      taxRate: n(t.taxRate) || undefined,
      gstApplicable: t.gstApplicable === undefined ? undefined : b(t.gstApplicable),
      hsn: opt(gst.hsn),
      gstRate: gst.rate || undefined,
      taxability: taxabilityOf(gst.taxability),
    };
    const cur = currencyKey(t.currencyName) ? (r.currency?.(s(t.currencyName)) ?? null) : null;
    if (cur) data.currencyId = cur;
    else if (t.currencyName !== undefined) delete data.currencyId;
    return data;
  },
  fromModel(d, nm) {
    return {
      currencyName: d.currencyId && nm.currency ? nm.currency(d.currencyId) : '',
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: d.special === 'profit-loss' ? 'Profit & Loss A/c' : '',
      parent: nm.group(d.groupId),
      mailingName: d.mailingName ?? '',
      address: (d.address ?? '').split('\n').filter((x) => x.trim()),
      state: d.state ?? '',
      country: d.country ?? '',
      pincode: d.pincode ?? '',
      phone: d.phone ?? '',
      email: d.email ?? '',
      pan: d.pan ?? '',
      gstRegType: gstRegTypeText(d.gstRegistrationType),
      gstin: d.gstin ?? '',
      taxType: d.taxType ? (d.taxType === 'others' ? 'Others' : d.taxType.toUpperCase()) : '',
      dutyHead: d.gstDutyHead ? DUTY_TEXT[d.gstDutyHead] : '',
      taxRate: d.taxRate ?? 0,
      billWise: d.billWise,
      creditPeriod: d.creditPeriodDays ?? 0,
      costCentres: d.costCentresApplicable,
      interest: Boolean(d.interestApplicable),
      affectsStock: d.inventoryAffected,
      accountHolder: d.bank?.accountHolder ?? '',
      accountNo: d.bank?.accountNo ?? '',
      ifsc: d.bank?.ifsc ?? '',
      swift: d.bank?.swift ?? '',
      bankName: d.bank?.bankName ?? '',
      branch: d.bank?.branch ?? '',
      gstApplicable: d.gstApplicable,
      opening: round2(-(d.openingBalance || 0)),
      bills: (d.openingBills ?? []).map((x) => ({
        name: x.name,
        date: x.date,
        amount: round2(-x.amount),
        creditPeriod: x.dueDate && x.date ? daysBetweenIso(x.date, x.dueDate) : 0,
      })),
      gst: { hsn: d.hsn ?? '', rate: d.gstRate ?? 0, taxability: taxabilityText(d.taxability) },
    };
  },
  genExtra(t) {
    const out: GNode[] = [];
    if (t.mailingName)
      out.push({
        tag: 'MAILINGNAME.LIST',
        attrs: [['TYPE', 'String']],
        children: [{ tag: 'MAILINGNAME', text: s(t.mailingName) }],
      });
    for (const x of t.bills as TBill[]) out.push(billNode(x));
    const g = t.gst as TGst;
    if (g.hsn || g.rate) out.push(gstNode(g));
    return out;
  },
};

/** '' for no currency or the base currency, else the lower-cased symbol (forex). */
function currencyKey(v: unknown): string {
  const t = s(v).trim().toLowerCase();
  return ['', '₹', 'rs', 'rs.', 'inr', '?'].includes(t) ? '' : t;
}

function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

function daysBetweenIso(a: string, c: string): number {
  const p = (x: string) => {
    const [y, m, d] = x.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.max(0, Math.round((p(c) - p(a)) / 86_400_000));
}

/* ----------------------------------------------------------- VOUCHERTYPE --- */

export const VOUCHER_BASES = new Set<string>([
  ...VOUCHER_TYPE_SEEDS.map((x) => x.name),
  'Manufacturing Journal',
]);

function numberingOf(v: string): VoucherType['numbering'] {
  const t = v.toLowerCase();
  if (t.startsWith('manual')) return 'manual';
  if (t.startsWith('none')) return 'none';
  return 'automatic';
}

const vtFields: Field[] = [
  F('parent', 'PARENT', 'ref', { always: true }),
  F('abbr', ['MAILINGNAME', 'ABBR'], 'text'),
  F('numbering', 'NUMBERINGMETHOD', 'text', {
    eq: (a, c) => numberingOf(s(a)) === numberingOf(s(c)),
    always: true,
  }),
  F('isActive', 'ISACTIVE', 'bool', { def: true, always: true }),
  F('preventDuplicates', 'PREVENTDUPLICATES', 'bool'),
  F('effectiveDates', 'USEEFFECTIVEDATE', 'bool'),
  F('zeroValued', 'USEZEROENTRIES', 'bool'),
  F('optional', 'ISOPTIONAL', 'bool'),
  F('commonNarration', ['COMMONNARRATION', 'ISCOMMONNARRATION'], 'bool', { def: true }),
  F('printAfterSave', 'PRINTAFTERSAVE', 'bool'),
  F('prefix', 'PREFIXLIST.LIST/NAME', 'text', { gen: false }),
  F('suffix', 'SUFFIXLIST.LIST/NAME', 'text', { gen: false }),
];

const voucherTypeSpec: MasterSpec<'voucherType'> = {
  kind: 'voucherType',
  tag: 'VOUCHERTYPE',
  fields: vtFields,
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    const name = s(t.name);
    const parent = s(t.parent);
    let base: VoucherBase = prev?.base ?? 'Journal';
    if (VOUCHER_BASES.has(s(t.reservedName))) base = s(t.reservedName) as VoucherBase;
    else if (VOUCHER_BASES.has(parent)) base = parent as VoucherBase;
    else if (parent) base = r.voucherTypeBase(parent) ?? base;
    else if (VOUCHER_BASES.has(name)) base = name as VoucherBase;
    return {
      ...prev,
      name: prev?.reserved ? prev.name : name,
      alias: opt((t.aliases as string[])[0]),
      base,
      abbreviation: s(t.abbr) || prev?.abbreviation || name.slice(0, 8),
      isActive: b(t.isActive),
      numbering: numberingOf(s(t.numbering)),
      prefix: opt(s(t.prefix)),
      suffix: opt(s(t.suffix)),
      startingNumber: prev?.startingNumber ?? 1,
      preventDuplicates: b(t.preventDuplicates) || undefined,
      useEffectiveDates: b(t.effectiveDates),
      allowZeroValued: b(t.zeroValued),
      isOptionalByDefault: b(t.optional),
      commonNarration: b(t.commonNarration),
      printAfterSave: b(t.printAfterSave),
    };
  },
  fromModel(d) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: d.reserved ? d.name : '',
      parent: d.base,
      abbr: d.abbreviation,
      numbering: d.numbering === 'manual' ? 'Manual' : d.numbering === 'none' ? 'None' : 'Automatic',
      isActive: d.isActive,
      preventDuplicates: Boolean(d.preventDuplicates),
      effectiveDates: d.useEffectiveDates,
      zeroValued: d.allowZeroValued,
      optional: d.isOptionalByDefault,
      commonNarration: d.commonNarration,
      printAfterSave: d.printAfterSave,
      prefix: d.prefix ?? '',
      suffix: d.suffix ?? '',
    };
  },
  genExtra(t) {
    const out: GNode[] = [];
    if (t.prefix)
      out.push({
        tag: 'PREFIXLIST.LIST',
        children: [
          { tag: 'DATE', text: '20170401' },
          { tag: 'NAME', text: s(t.prefix) },
        ],
      });
    if (t.suffix)
      out.push({
        tag: 'SUFFIXLIST.LIST',
        children: [
          { tag: 'DATE', text: '20170401' },
          { tag: 'NAME', text: s(t.suffix) },
        ],
      });
    return out;
  },
};

/* ------------------------------------------------------------------ UNIT --- */

const unitSpec: MasterSpec<'unit'> = {
  kind: 'unit',
  tag: 'UNIT',
  fields: [
    F('isSimple', 'ISSIMPLEUNIT', 'bool', { def: true, always: true }),
    F('formalName', 'ORIGINALNAME', 'text'),
    F('baseUnits', 'BASEUNITS', 'ref'),
    F('addlUnits', 'ADDITIONALUNITS', 'ref'),
    F('conversion', 'CONVERSION', 'num'),
    F('decimals', 'DECIMALPLACES', 'num', { always: true, fmt: (v) => V.fmtTallyNumber(n(v)) }),
    F('uqc', 'GSTREPUOM', 'text'),
  ],
  read(el) {
    const t = baseRead(el, this.fields);
    if (!at(el, 'ISSIMPLEUNIT') && t.baseUnits) t.isSimple = false;
    return t;
  },
  toModel(t, r, prev) {
    const simple = b(t.isSimple);
    return {
      ...prev,
      type: simple ? 'simple' : 'compound',
      symbol: s(t.name),
      formalName: opt(s(t.formalName)),
      uqc: opt(s(t.uqc)),
      decimals: n(t.decimals),
      firstUnitId: simple ? undefined : (r.unit(s(t.baseUnits)) ?? undefined),
      conversion: simple ? undefined : n(t.conversion) || undefined,
      secondUnitId: simple ? undefined : (r.unit(s(t.addlUnits)) ?? undefined),
    };
  },
  fromModel(d, nm) {
    return {
      name: d.symbol,
      aliases: [],
      reservedName: '',
      isSimple: d.type !== 'compound',
      formalName: d.formalName ?? '',
      baseUnits: d.type === 'compound' ? nm.unit(d.firstUnitId) : '',
      addlUnits: d.type === 'compound' ? nm.unit(d.secondUnitId) : '',
      conversion: d.type === 'compound' ? (d.conversion ?? 0) : 0,
      decimals: d.decimals,
      uqc: d.uqc ?? '',
    };
  },
};

/* ---------------------------------------------------------------- GODOWN --- */

const godownSpec: MasterSpec<'godown'> = {
  kind: 'godown',
  tag: 'GODOWN',
  fields: [
    F('parent', 'PARENT', 'ref'),
    F('address', 'ADDRESS.LIST', 'lines', { item: 'ADDRESS' }),
    F('thirdParty', 'ISEXTERNAL', 'bool', {
      get: (el) => V.yes(textOf(child(el, 'ISEXTERNAL'))) || V.yes(textOf(child(el, 'ISINTERNAL'))),
    }),
    // "Third party stock with us" (job-work).
    F('thirdPartyWithUs', 'ISINTERNAL', 'bool'),
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    return {
      ...prev,
      name: prev?.reserved ? prev.name : s(t.name),
      alias: opt((t.aliases as string[])[0]),
      parentId: t.parent ? r.godown(s(t.parent)) : null,
      address: opt((t.address as string[]).join('\n')),
      thirdParty: b(t.thirdParty) || undefined,
      thirdPartyWithUs: b(t.thirdPartyWithUs) || undefined,
    };
  },
  fromModel(d, nm) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: d.reserved ? d.name : '',
      parent: nm.godown(d.parentId),
      address: (d.address ?? '').split('\n').filter((x) => x.trim()),
      thirdParty: Boolean(d.thirdParty) && !d.thirdPartyWithUs,
      thirdPartyWithUs: Boolean(d.thirdPartyWithUs),
    };
  },
};

/* ------------------------------------------------------------ STOCKGROUP --- */

const stockGroupSpec: MasterSpec<'stockGroup'> = {
  kind: 'stockGroup',
  tag: 'STOCKGROUP',
  fields: [
    F('parent', 'PARENT', 'ref', { always: true }),
    F('addable', 'ISADDABLE', 'bool', { def: true, always: true }),
    gstApplicableField,
    gstField,
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    const gst = t.gst as TGst;
    return {
      ...prev,
      name: s(t.name),
      alias: opt((t.aliases as string[])[0]),
      parentId: t.parent ? r.stockGroup(s(t.parent)) : null,
      addQuantities: b(t.addable),
      gstApplicable: t.gstApplicable === undefined ? undefined : b(t.gstApplicable),
      hsn: opt(gst.hsn),
      gstRate: gst.rate || undefined,
    };
  },
  fromModel(d, nm) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: '',
      parent: nm.stockGroup(d.parentId),
      addable: d.addQuantities,
      gstApplicable: d.gstApplicable,
      gst: { hsn: d.hsn ?? '', rate: d.gstRate ?? 0, taxability: '' },
    };
  },
  genExtra(t) {
    const g = t.gst as TGst;
    return g.hsn || g.rate ? [gstNode(g)] : [];
  },
};

/* --------------------------------------------------------- STOCKCATEGORY --- */

const stockCategorySpec: MasterSpec<'stockCategory'> = {
  kind: 'stockCategory',
  tag: 'STOCKCATEGORY',
  fields: [F('parent', 'PARENT', 'ref', { always: true })],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev): StockCategory {
    return {
      ...prev,
      name: s(t.name),
      alias: opt((t.aliases as string[])[0]),
      parentId: t.parent ? r.stockCategory(s(t.parent)) : null,
    };
  },
  fromModel(d, nm) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: '',
      parent: nm.stockCategory(d.parentId),
    };
  },
};

/* ------------------------------------------------------------- STOCKITEM --- */

const COSTING: Record<string, StockItem['costingMethod']> = {
  'avg. cost': 'avg',
  'average cost': 'avg',
  fifo: 'fifo',
  lifo: 'lifo',
  'lifo annual': 'lifo',
  'last purchase cost': 'last-purchase',
  'std. cost': 'standard',
  'standard cost': 'standard',
};
const COSTING_TEXT: Record<StockItem['costingMethod'], string> = {
  avg: 'Avg. Cost',
  fifo: 'FIFO',
  lifo: 'LIFO Annual',
  'last-purchase': 'Last Purchase Cost',
  standard: 'Std. Cost',
};
const VALUATION: Record<string, StockItem['marketValuation']> = {
  'avg. price': 'avg-price',
  'average price': 'avg-price',
  'last sale price': 'last-sale',
  'std. price': 'std-price',
  'standard price': 'std-price',
};
const VALUATION_TEXT: Record<StockItem['marketValuation'], string> = {
  'avg-price': 'Avg. Price',
  'last-sale': 'Last Sale Price',
  'std-price': 'Std. Price',
};

const qtyFmt = (v: unknown, t: T) => V.fmtTallyQty(n(v), s(t.baseUnits), n(t.qtyDecimals));

const stockItemSpec: MasterSpec<'stockItem'> = {
  kind: 'stockItem',
  tag: 'STOCKITEM',
  fields: [
    F('parent', 'PARENT', 'ref', { always: true }),
    F('category', 'CATEGORY', 'ref'),
    F('description', 'DESCRIPTION', 'text'),
    F('partNo', 'PARTNO', 'text', { gen: false }),
    F('gstTypeOfSupply', 'GSTTYPEOFSUPPLY', 'text'),
    F('costing', 'COSTINGMETHOD', 'text', {
      eq: (a, c) => (COSTING[s(a).toLowerCase()] ?? 'avg') === (COSTING[s(c).toLowerCase()] ?? 'avg'),
    }),
    F('valuation', 'VALUATIONMETHOD', 'text', {
      eq: (a, c) =>
        (VALUATION[s(a).toLowerCase()] ?? 'avg-price') === (VALUATION[s(c).toLowerCase()] ?? 'avg-price'),
    }),
    F('baseUnits', 'BASEUNITS', 'ref', { always: true }),
    F('addlUnits', 'ADDITIONALUNITS', 'ref'),
    F('denominator', 'DENOMINATOR', 'num'),
    F('conversion', 'CONVERSION', 'num'),
    gstApplicableField,
    gstField,
    F('openingQty', 'OPENINGBALANCE', 'num', {
      get: (el) => V.parseTallyQty(textOf(child(el, 'OPENINGBALANCE'))).qty,
      fmt: qtyFmt,
    }),
    F('openingValue', 'OPENINGVALUE', 'amount'),
    F('openingRate', 'OPENINGRATE', 'num', {
      get: (el) => V.parseTallyRate(textOf(child(el, 'OPENINGRATE'))).rate,
      fmt: (v, t) => V.fmtTallyRate(n(v), s(t.baseUnits)),
      eq: (a, c) => Math.abs(n(a) - n(c)) < 0.005,
    }),
    F('openingGodown', 'BATCHALLOCATIONS.LIST/GODOWNNAME', 'ref', { gen: false }),
    F('openingBatch', 'BATCHALLOCATIONS.LIST/BATCHNAME', 'text', {
      gen: false,
      get: (el) => batchName(textOf(at(el, 'BATCHALLOCATIONS.LIST/BATCHNAME'))),
    }),
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev) {
    const gst = t.gst as TGst;
    const unitId = t.baseUnits ? r.unit(s(t.baseUnits)) : null;
    const altUnitId = t.addlUnits ? r.unit(s(t.addlUnits)) : null;
    const supply = s(t.gstTypeOfSupply).toLowerCase();
    return {
      ...prev,
      name: s(t.name),
      alias: opt((t.aliases as string[])[0]),
      partNo: opt(s(t.partNo)),
      description: opt(s(t.description)),
      groupId: t.parent ? r.stockGroup(s(t.parent)) : null,
      categoryId: t.category ? r.stockCategory(s(t.category)) : null,
      unitId,
      altUnitId: altUnitId ?? undefined,
      conversion: altUnitId ? n(t.denominator) || undefined : undefined,
      altConversion: altUnitId ? n(t.conversion) || undefined : undefined,
      gstApplicable: t.gstApplicable === undefined ? Boolean(gst.hsn || gst.rate) : b(t.gstApplicable),
      hsn: opt(gst.hsn),
      gstRate: gst.rate || undefined,
      taxability: taxabilityOf(gst.taxability),
      typeOfSupply: supply === 'services' ? 'services' : supply === 'goods' ? 'goods' : undefined,
      costingMethod: COSTING[s(t.costing).toLowerCase()] ?? 'avg',
      marketValuation: VALUATION[s(t.valuation).toLowerCase()] ?? 'avg-price',
      openingQty: n(t.openingQty),
      openingRate:
        n(t.openingRate) || (n(t.openingQty) ? Math.abs(round2(n(t.openingValue) / n(t.openingQty))) : 0),
      openingValue: round2(Math.abs(n(t.openingValue))),
      openingGodownId: t.openingGodown ? r.godown(s(t.openingGodown)) : null,
      openingBatch: opt(s(t.openingBatch)),
    };
  },
  fromModel(d, nm) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: '',
      parent: nm.stockGroup(d.groupId),
      category: nm.stockCategory(d.categoryId),
      description: d.description ?? '',
      partNo: d.partNo ?? '',
      gstTypeOfSupply: d.typeOfSupply === 'services' ? 'Services' : d.typeOfSupply === 'goods' ? 'Goods' : '',
      costing: COSTING_TEXT[d.costingMethod] ?? 'Avg. Cost',
      valuation: VALUATION_TEXT[d.marketValuation] ?? 'Avg. Price',
      baseUnits: nm.unit(d.unitId),
      addlUnits: nm.unit(d.altUnitId),
      denominator: d.altUnitId ? (d.conversion ?? 0) : 0,
      conversion: d.altUnitId ? (d.altConversion ?? 0) : 0,
      qtyDecimals: nm.unitDecimals(d.unitId),
      gstApplicable: d.gstApplicable,
      gst: { hsn: d.hsn ?? '', rate: d.gstRate ?? 0, taxability: taxabilityText(d.taxability) },
      openingQty: d.openingQty || 0,
      openingValue: round2(-(d.openingValue || 0)),
      openingRate: d.openingRate || 0,
      openingGodown: d.openingGodownId ? nm.godown(d.openingGodownId) : '',
      openingBatch: d.openingBatch ?? '',
    };
  },
  patchExtra(el, oldT, newT, ctx) {
    // Opening godown / batch: keep a single allocation in step with the opening balance.
    const changed =
      !fieldEq(
        this.fields.find((f) => f.key === 'openingQty')!,
        oldT.openingQty,
        newT.openingQty,
      ) ||
      round2(n(oldT.openingValue)) !== round2(n(newT.openingValue)) ||
      s(oldT.openingGodown).toLowerCase() !== s(newT.openingGodown).toLowerCase() ||
      s(oldT.openingBatch) !== s(newT.openingBatch);
    if (!changed) return;
    const allocs = children(el, 'BATCHALLOCATIONS.LIST');
    for (const a of allocs) removeChild(el, a);
    if (n(newT.openingQty) || n(newT.openingValue)) appendGenerated(el, openingBatchNode(newT), ctx);
  },
  genExtra(t) {
    const g = t.gst as TGst;
    const out: GNode[] = g.hsn || g.rate ? [gstNode(g)] : [];
    if (n(t.openingQty) || n(t.openingValue)) out.push(openingBatchNode(t));
    return out;
  },
};

function batchName(v: string): string {
  const t = V.clean(v);
  return /^primary batch$/i.test(t) ? '' : t;
}

function openingBatchNode(t: T): GNode {
  return {
    tag: 'BATCHALLOCATIONS.LIST',
    children: [
      { tag: 'GODOWNNAME', text: s(t.openingGodown) || 'Main Location' },
      { tag: 'BATCHNAME', text: s(t.openingBatch) || 'Primary Batch' },
      { tag: 'OPENINGBALANCE', text: qtyFmt(t.openingQty, t) },
      { tag: 'OPENINGVALUE', text: V.fmtTallyAmount(n(t.openingValue)) },
      { tag: 'OPENINGRATE', text: V.fmtTallyRate(n(t.openingRate), s(t.baseUnits)) },
    ],
  };
}

/* ---------------------------------------------------------- COSTCATEGORY --- */

const costCategorySpec: MasterSpec<'costCategory'> = {
  kind: 'costCategory',
  tag: 'COSTCATEGORY',
  fields: [
    F('revenue', 'ALLOCATEREVENUE', 'bool', { always: true }),
    F('nonRevenue', 'ALLOCATENONREVENUE', 'bool', { always: true }),
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, _r, prev): CostCategory {
    return {
      ...prev,
      name: prev?.reserved ? prev.name : s(t.name),
      alias: opt((t.aliases as string[])[0]),
      allocateRevenue: b(t.revenue),
      allocateNonRevenue: b(t.nonRevenue),
    };
  },
  fromModel(d) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: d.reserved ? d.name : '',
      revenue: d.allocateRevenue,
      nonRevenue: d.allocateNonRevenue,
    };
  },
};

/* ------------------------------------------------------------ COSTCENTRE --- */

const costCentreSpec: MasterSpec<'costCentre'> = {
  kind: 'costCentre',
  tag: 'COSTCENTRE',
  fields: [
    F('parent', 'PARENT', 'ref', { always: true }),
    F('category', 'CATEGORY', 'ref', { always: true }),
  ],
  read(el) {
    return baseRead(el, this.fields);
  },
  toModel(t, r, prev): CostCentre {
    return {
      ...prev,
      name: s(t.name),
      alias: opt((t.aliases as string[])[0]),
      categoryId: r.costCategory(s(t.category) || 'Primary Cost Category') ?? prev?.categoryId ?? '',
      parentId: t.parent ? r.costCentre(s(t.parent)) : null,
    };
  },
  fromModel(d, nm) {
    return {
      name: d.tally?.name ?? d.name,
      aliases: d.alias ? [d.alias] : [],
      reservedName: '',
      parent: nm.costCentre(d.parentId),
      category: nm.costCategory(d.categoryId),
    };
  },
};

/* -------------------------------------------------------------- CURRENCY --- */

const currencySpec: MasterSpec<'currency'> = {
  kind: 'currency',
  tag: 'CURRENCY',
  fields: [
    F('formalName', ['MAILINGNAME', 'ORIGINALNAME'], 'text'),
    F('expanded', 'EXPANDEDSYMBOL', 'text', { gen: false }),
    F('decimals', 'DECIMALPLACES', 'num', { always: true, fmt: (v) => V.fmtTallyNumber(n(v)) }),
    // forex area: "Suffix symbol to amount" and "Word representing amount after decimal".
    F('suffix', 'ISSUFFIX', 'bool'),
    F('decimalWord', 'DECIMALSYMBOL', 'text'),
  ],
  read(el) {
    const t = baseRead(el, this.fields);
    if (!at(el, 'DECIMALPLACES')) t.decimals = 2;
    return t;
  },
  toModel(t, _r, prev): Currency {
    return {
      ...prev,
      symbol: s(t.name),
      formalName: s(t.formalName) || s(t.expanded) || s(t.name),
      decimals: n(t.decimals),
      suffixSymbol: b(t.suffix) || undefined,
      decimalWord: s(t.decimalWord) || undefined,
    };
  },
  fromModel(d) {
    return {
      name: d.symbol,
      aliases: [],
      reservedName: d.reserved ? d.symbol : '',
      formalName: d.formalName,
      expanded: '',
      decimals: d.decimals,
      suffix: Boolean(d.suffixSymbol),
      decimalWord: d.decimalWord ?? '',
    };
  },
};

/* -------------------------------------------------------------------- all --- */

export const MASTER_SPECS: { [K in MasterKind]: MasterSpec<K> } = {
  group: groupSpec,
  ledger: ledgerSpec,
  voucherType: voucherTypeSpec,
  unit: unitSpec,
  godown: godownSpec,
  stockGroup: stockGroupSpec,
  stockCategory: stockCategorySpec,
  stockItem: stockItemSpec,
  costCategory: costCategorySpec,
  costCentre: costCentreSpec,
  currency: currencySpec,
};

/** Tally tag → our kind. */
export const TAG_TO_KIND: Record<string, MasterKind> = Object.fromEntries(
  (Object.keys(MASTER_SPECS) as MasterKind[]).map((k) => [MASTER_SPECS[k].tag, k]),
) as Record<string, MasterKind>;

/** Order masters must be created in (dependencies first). */
export const MASTER_ORDER: MasterKind[] = [
  'currency',
  'group',
  'costCategory',
  'costCentre',
  'unit',
  'godown',
  'stockGroup',
  'stockCategory',
  'voucherType',
  'ledger',
  'stockItem',
];

/** Read a Tally-level view of a master element. */
export function readMaster(kind: MasterKind, el: XNode): T {
  return MASTER_SPECS[kind].read(el);
}

/** Generate a fresh master element. */
export function genMaster(kind: MasterKind, t: T, action: string | null): GNode {
  const spec = MASTER_SPECS[kind] as MasterSpec;
  const attrs: [string, string][] = [['NAME', s(t.name)]];
  if (t.reservedName) attrs.push(['RESERVEDNAME', s(t.reservedName)]);
  if (action) attrs.push(['ACTION', action]);
  const kids: GNode[] = [];
  // Units carry their symbol in <NAME>; currencies in ORIGINALNAME (no language names).
  if (kind === 'unit') kids.push({ tag: 'NAME', text: s(t.name) });
  if (kind === 'currency') kids.push({ tag: 'ORIGINALNAME', text: s(t.name) });
  kids.push(...genFields(spec.fields, t));
  if (spec.genExtra) kids.push(...spec.genExtra(t));
  if (kind === 'unit' || kind === 'currency') return { tag: spec.tag, attrs, children: kids };
  kids.push({
    tag: 'LANGUAGENAME.LIST',
    children: [
      {
        tag: 'NAME.LIST',
        attrs: [['TYPE', 'String']],
        children: [s(t.name), ...((t.aliases as string[]) ?? [])].map((x) => ({ tag: 'NAME', text: x })),
      },
      { tag: 'LANGUAGEID', text: ' 1033' },
    ],
  });
  return { tag: spec.tag, attrs, children: kids };
}

export { readField };
