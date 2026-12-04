/**
 * Tally VOUCHER elements ⇄ our Voucher.
 *
 * Tally signs: ledger AMOUNT negative = Debit (ours = −AMOUNT); inventory AMOUNT
 * negative for stock coming in (purchase), positive going out (sales).
 * Item invoices carry the sales/purchase ledger inside each inventory entry
 * (ACCOUNTINGALLOCATIONS.LIST); in our model that ledger is an ordinary ledger
 * line (sum of the items), and the inventory entry points at it via `ledgerId`.
 */
import { round2, roundTo } from '../format';
import { newId } from '../ids';
import type {
  BillAllocation,
  BillRefType,
  CostAllocation,
  ForexAmount,
  InventoryEntry,
  LedgerEntry,
  Voucher,
  VoucherBase,
} from '../types';
import { F, type Field, type T, type WriteCtx, appendGenerated, patchFields, readFields } from './fields';
import { gstRegTypeOf, gstRegTypeText, type Names } from './masters';
import {
  type GNode,
  type XNode,
  at,
  attr,
  child,
  childIndent,
  children,
  gen,
  insertChild,
  markDirty,
  removeChild,
  setAttr,
  setText,
  textOf,
} from './xml';
import * as V from './values';

/* ------------------------------------------------------------ Tally view --- */

export interface TBillAlloc {
  el?: XNode;
  name: string;
  type: string;
  amount: number;
  creditPeriod: number;
  /** Forex amount ("$1000.00 @ ₹ 83/$ = ₹ 83000.00"), signed like amount (forex area). */
  forex?: V.TallyForex;
}

export interface TBank {
  transactionType: string;
  instrumentNo: string;
  instrumentDate: string;
  bankDate: string;
}

export interface TCost {
  category: string;
  centres: { name: string; amount: number }[];
}

export interface TBatch {
  el?: XNode;
  godown: string;
  batch: string;
  qty: number;
  billedQty: number;
  amount: number;
  tracking: string;
  orderNo: string;
  dueDate: string;
}

export interface TInv {
  el?: XNode;
  listTag: string;
  item: string;
  deemedPositive: boolean | undefined;
  rate: number;
  rateUnit: string;
  qty: number;
  qtyUnit: string;
  billedQty: number;
  discount: number;
  amount: number;
  batches: TBatch[];
  accounting: { el?: XNode; ledger: string; amount: number }[];
  description: string[];
  /** Decimals of the item's unit (export formatting). */
  decimals?: number;
}

export interface TLedger {
  el?: XNode;
  listTag: string;
  ledger: string;
  amount: number;
  isParty: boolean;
  bills: TBillAlloc[];
  bank: TBank | null;
  costs: TCost[];
  inventory: TInv[];
  narration: string;
  /** Forex amount of the entry, signed like amount (forex area). */
  forex?: V.TallyForex;
}

export interface TVoucher extends T {
  vchType: string;
  ledgers: TLedger[];
  inventory: TInv[];
  guid: string;
  masterId: string;
  alterId: string;
  remoteId: string;
  view: string;
  entryMode: string;
  isInvoice: boolean;
}

const s = (v: unknown) => String(v ?? '');

/** Header fields patched generically. Keys starting with p./d. map into party/dispatch. */
const HEADER: Field[] = [
  F('date', 'DATE', 'date', { always: true }),
  F('effectiveDate', 'EFFECTIVEDATE', 'date'),
  F('vchTypeName', 'VOUCHERTYPENAME', 'ref', { always: true }),
  F('number', 'VOUCHERNUMBER', 'text', { always: true }),
  F('reference', 'REFERENCE', 'text'),
  F('referenceDate', 'REFERENCEDATE', 'date'),
  F('narration', 'NARRATION', 'raw', {
    eq: (a, b) => s(a).replace(/\r\n/g, '\n').trim() === s(b).replace(/\r\n/g, '\n').trim(),
  }),
  F('party', 'PARTYLEDGERNAME', 'ref'),
  F('isOptional', 'ISOPTIONAL', 'bool'),
  F('isCancelled', 'ISCANCELLED', 'bool'),
  F('isPostDated', 'ISPOSTDATED', 'bool'),
  F('p.name', ['PARTYMAILINGNAME'], 'text'),
  F('p.address', ['ADDRESS.LIST'], 'lines', { item: 'ADDRESS' }),
  F('p.state', ['STATENAME'], 'text'),
  F('p.country', ['COUNTRYOFRESIDENCE'], 'text'),
  F('p.gstin', ['PARTYGSTIN'], 'text'),
  F('p.gstRegistrationType', ['GSTREGISTRATIONTYPE'], 'text', {
    eq: (a, b) => gstRegTypeOf(s(a)) === gstRegTypeOf(s(b)),
  }),
  F('p.placeOfSupply', ['PLACEOFSUPPLY'], 'text'),
  F('p.consigneeName', ['BASICBUYERNAME', 'CONSIGNEEMAILINGNAME'], 'text'),
  F('p.consigneeAddress', ['BASICBUYERADDRESS.LIST'], 'lines', { item: 'BASICBUYERADDRESS' }),
  F('p.consigneeState', ['CONSIGNEESTATENAME'], 'text'),
  F('p.consigneeGstin', ['CONSIGNEEGSTIN'], 'text'),
  F('d.deliveryNoteNos', ['INVOICEDELNOTES.LIST/BASICSHIPDELIVERYNOTE'], 'text'),
  F('d.dispatchDocNo', ['BASICSHIPDOCUMENTNO'], 'text'),
  F('d.dispatchedThrough', ['BASICSHIPPEDBY'], 'text'),
  F('d.destination', ['BASICFINALDESTINATION'], 'text'),
  F('d.carrierName', ['EICHECKPOST'], 'text'),
  F('d.billOfLading', ['BILLOFLADINGNO'], 'text'),
  F('d.vehicleNo', ['BASICSHIPVESSELNO'], 'text'),
  F('d.orderNos', ['INVOICEORDERLIST.LIST/BASICPURCHASEORDERNO'], 'text'),
  F('d.modeOfPayment', ['BASICDUEDATEOFPYMT'], 'text'),
  F('d.otherReferences', ['BASICORDERREF'], 'text'),
  F('d.termsOfDelivery', ['BASICORDERTERMS.LIST/BASICORDERTERMS'], 'text'),
  F('e.irn', ['IRN'], 'text'),
  F('e.ackNo', ['IRNACKNO'], 'text'),
  F('e.ackDate', ['IRNACKDATE'], 'date'),
  F('w.number', ['EWAYBILLDETAILS.LIST/BILLNUMBER'], 'text'),
  F('w.date', ['EWAYBILLDETAILS.LIST/BILLDATE'], 'date'),
];

const LEDGER_LISTS = new Set(['ALLLEDGERENTRIES.LIST', 'LEDGERENTRIES.LIST']);
const INV_LISTS = new Set([
  'ALLINVENTORYENTRIES.LIST',
  'INVENTORYENTRIES.LIST',
  'INVENTORYENTRIESIN.LIST',
  'INVENTORYENTRIESOUT.LIST',
]);

/* ------------------------------------------------------------------ read --- */

function readBills(el: XNode): TBillAlloc[] {
  return children(el, 'BILLALLOCATIONS.LIST')
    .map((b) => ({
      el: b,
      name: textOf(child(b, 'NAME')).trim(),
      type: V.clean(textOf(child(b, 'BILLTYPE'))),
      amount: V.parseTallyAmount(textOf(child(b, 'AMOUNT'))),
      creditPeriod: V.parseDays(textOf(child(b, 'BILLCREDITPERIOD'))) ?? 0,
      ...forexOf(textOf(child(b, 'AMOUNT'))),
    }))
    .filter((b) => b.name || b.type);
}

/** { forex } when an AMOUNT is a forex amount (forex area). */
function forexOf(text: string): { forex?: V.TallyForex } {
  const fx = V.parseTallyForex(text);
  return fx ? { forex: fx } : {};
}

function readBank(el: XNode): TBank | null {
  const b = child(el, 'BANKALLOCATIONS.LIST');
  if (!b) return null;
  return {
    transactionType: V.clean(textOf(child(b, 'TRANSACTIONTYPE'))),
    instrumentNo: V.clean(textOf(child(b, 'INSTRUMENTNUMBER'))),
    instrumentDate: V.parseTallyDate(textOf(child(b, 'INSTRUMENTDATE'))),
    bankDate: V.parseTallyDate(textOf(child(b, 'BANKERSDATE'))),
  };
}

function readCosts(el: XNode): TCost[] {
  const out: TCost[] = [];
  for (const c of children(el, 'CATEGORYALLOCATIONS.LIST')) {
    out.push({
      category: V.clean(textOf(child(c, 'CATEGORY'))),
      centres: children(c, 'COSTCENTREALLOCATIONS.LIST').map((cc) => ({
        name: textOf(child(cc, 'NAME')).trim(),
        amount: V.parseTallyAmount(textOf(child(cc, 'AMOUNT'))),
      })),
    });
  }
  // Older exports: cost centres directly under the entry.
  const direct = children(el, 'COSTCENTREALLOCATIONS.LIST');
  if (direct.length) {
    out.push({
      category: '',
      centres: direct.map((cc) => ({
        name: textOf(child(cc, 'NAME')).trim(),
        amount: V.parseTallyAmount(textOf(child(cc, 'AMOUNT'))),
      })),
    });
  }
  return out;
}

function readInv(el: XNode, listTag: string): TInv {
  const qty = V.parseTallyQty(textOf(child(el, 'ACTUALQTY')));
  const billed = V.parseTallyQty(textOf(child(el, 'BILLEDQTY')));
  const rate = V.parseTallyRate(textOf(child(el, 'RATE')));
  const dp = textOf(child(el, 'ISDEEMEDPOSITIVE')).trim();
  return {
    el,
    listTag,
    item: textOf(child(el, 'STOCKITEMNAME')).trim(),
    deemedPositive: dp ? V.yes(dp) : undefined,
    rate: rate.rate,
    rateUnit: rate.unit,
    qty: Math.abs(qty.qty || billed.qty),
    qtyUnit: qty.unit || billed.unit,
    billedQty: Math.abs(billed.qty || qty.qty),
    discount: V.parseTallyNumber(textOf(child(el, 'DISCOUNT'))),
    amount: V.parseTallyAmount(textOf(child(el, 'AMOUNT'))),
    batches: children(el, 'BATCHALLOCATIONS.LIST').map((b) => {
      const bq = V.parseTallyQty(textOf(child(b, 'ACTUALQTY')));
      const bb = V.parseTallyQty(textOf(child(b, 'BILLEDQTY')));
      return {
        el: b,
        godown: V.clean(textOf(child(b, 'GODOWNNAME'))),
        batch: batchName(textOf(child(b, 'BATCHNAME'))),
        qty: Math.abs(bq.qty),
        billedQty: Math.abs(bb.qty || bq.qty),
        amount: V.parseTallyAmount(textOf(child(b, 'AMOUNT'))),
        tracking: V.clean(textOf(child(b, 'TRACKINGNUMBER'))),
        orderNo: V.clean(textOf(child(b, 'ORDERNO'))),
        dueDate: V.parseTallyDate(textOf(child(b, 'ORDERDUEDATE'))),
      };
    }),
    accounting: children(el, 'ACCOUNTINGALLOCATIONS.LIST').map((a) => ({
      el: a,
      ledger: textOf(child(a, 'LEDGERNAME')).trim(),
      amount: V.parseTallyAmount(textOf(child(a, 'AMOUNT'))),
    })),
    description: children(child(el, 'BASICUSERDESCRIPTION.LIST') ?? el, 'BASICUSERDESCRIPTION').map((d) =>
      textOf(d),
    ),
  };
}

function batchName(v: string): string {
  const t = V.clean(v);
  return /^primary batch$/i.test(t) ? '' : t;
}

function readLedgerEntry(el: XNode, listTag: string): TLedger {
  return {
    el,
    listTag,
    ledger: textOf(child(el, 'LEDGERNAME')).trim(),
    amount: V.parseTallyAmount(textOf(child(el, 'AMOUNT'))),
    ...forexOf(textOf(child(el, 'AMOUNT'))),
    isParty: V.yes(textOf(child(el, 'ISPARTYLEDGER'))),
    bills: readBills(el),
    bank: readBank(el),
    costs: readCosts(el),
    inventory: children(el, 'INVENTORYALLOCATIONS.LIST').map((i) => readInv(i, 'INVENTORYALLOCATIONS.LIST')),
    narration: V.clean(textOf(child(el, 'NARRATION'))),
  };
}

export function readVoucher(el: XNode): TVoucher {
  const t = readFields(el, HEADER) as TVoucher;
  t.vchType = (V.clean(textOf(child(el, 'VOUCHERTYPENAME'))) || attr(el, 'VCHTYPE') || '').trim();
  t.vchTypeName = t.vchType;
  if (!t.date) t.date = V.parseTallyDate(attr(el, 'DATE'));
  t.ledgers = [];
  t.inventory = [];
  for (const c of children(el)) {
    if (LEDGER_LISTS.has(c.name)) t.ledgers.push(readLedgerEntry(c, c.name));
    else if (INV_LISTS.has(c.name)) t.inventory.push(readInv(c, c.name));
  }
  t.guid = V.clean(textOf(child(el, 'GUID')));
  t.masterId = textOf(child(el, 'MASTERID')).trim();
  t.alterId = textOf(child(el, 'ALTERID')).trim();
  t.remoteId = attr(el, 'REMOTEID') ?? '';
  t.view = V.clean(textOf(child(el, 'PERSISTEDVIEW'))) || attr(el, 'OBJVIEW') || '';
  t.entryMode = V.clean(textOf(child(el, 'VCHENTRYMODE')));
  t.isInvoice = V.yes(textOf(child(el, 'ISINVOICE')));
  return t;
}

/* -------------------------------------------------------------- to model --- */

export interface VoucherResolve {
  ledger(name: string): string;
  stockItem(name: string, unit: string): string;
  unit(name: string): string | null;
  godown(name: string): string | null;
  costCentre(name: string, category: string): string;
  /** Unit symbol of an item (to decide whether the rate unit is the item's unit). */
  itemUnit(itemId: string): string;
  /** Currency id of a currency symbol (forex amounts); null when unknown. */
  currency?(symbol: string): string | null;
}

const BILL_TYPES: Record<string, BillRefType> = {
  'new ref': 'new',
  'agst ref': 'agst',
  advance: 'advance',
  'on account': 'on-account',
};
const BILL_TYPE_TEXT: Record<BillRefType, string> = {
  new: 'New Ref',
  agst: 'Agst Ref',
  advance: 'Advance',
  'on-account': 'On Account',
};
const TXN: Record<string, LedgerEntry['transactionType']> = {
  cheque: 'cheque',
  'cheque/dd': 'cheque',
  'e-fund transfer': 'e-fund-transfer',
  'inter bank transfer': 'e-fund-transfer',
  cash: 'cash',
  others: 'others',
};
const TXN_TEXT: Record<NonNullable<LedgerEntry['transactionType']>, string> = {
  cheque: 'Cheque',
  'e-fund-transfer': 'e-Fund Transfer',
  cash: 'Cash',
  others: 'Others',
};

function invToModel(i: TInv, base: VoucherBase, r: VoucherResolve, ledgerId?: string): InventoryEntry {
  const itemId = r.stockItem(i.item, i.qtyUnit || i.rateUnit);
  const first = i.batches[0];
  let inward: boolean;
  if (i.listTag === 'INVENTORYENTRIESIN.LIST') inward = true;
  else if (i.listTag === 'INVENTORYENTRIESOUT.LIST') inward = false;
  else if (i.deemedPositive !== undefined) inward = i.deemedPositive;
  else if (i.amount) inward = i.amount < 0;
  else inward = defaultInwardOf(base);
  const amount = round2(Math.abs(i.amount || i.qty * i.rate));
  const e: InventoryEntry = {
    id: newId(),
    stockItemId: itemId,
    godownId: first?.godown ? r.godown(first.godown) : null,
    qty: roundTo(i.qty, 4),
    rate: i.rate || (i.qty ? roundTo(amount / i.qty, 4) : 0),
    amount,
    inward,
  };
  if (first?.batch) e.batch = first.batch;
  if (i.billedQty && Math.abs(i.billedQty - i.qty) > 1e-9) e.billedQty = roundTo(i.billedQty, 4);
  if (i.rateUnit) e.perUnitId = r.unit(i.rateUnit);
  if (i.discount) e.discountPct = i.discount;
  const ledger = ledgerId ?? (i.accounting[0]?.ledger ? r.ledger(i.accounting[0].ledger) : undefined);
  if (ledger) e.ledgerId = ledger;
  if (first?.tracking) e.trackingNo = first.tracking;
  if (first?.orderNo) e.orderNo = first.orderNo;
  if (first?.dueDate) e.dueOn = first.dueDate;
  if (i.description.length) e.description = i.description.join('\n');
  return e;
}

function defaultInwardOf(base: VoucherBase): boolean {
  return [
    'Purchase',
    'Credit Note',
    'Receipt Note',
    'Rejections In',
    'Purchase Order',
    'Material In',
  ].includes(base);
}

const INVOICE_BASES = new Set<VoucherBase>(['Sales', 'Purchase', 'Credit Note', 'Debit Note']);
const ACCOUNTING = new Set<VoucherBase>([
  'Contra',
  'Payment',
  'Receipt',
  'Journal',
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Memorandum',
  'Reversing Journal',
]);

export function voucherToModel(
  t: TVoucher,
  voucherTypeId: string,
  base: VoucherBase,
  r: VoucherResolve,
  prev: Voucher | undefined,
): Voucher {
  const ledgerEntries: LedgerEntry[] = [];
  const inventoryEntries: InventoryEntry[] = [];
  for (const le of t.ledgers) {
    const ledgerId = r.ledger(le.ledger);
    const e: LedgerEntry = { id: newId(), ledgerId, amount: round2(-le.amount) };
    const fxModel = (fx: V.TallyForex | undefined) => {
      const cid = fx ? r.currency?.(fx.symbol) : null;
      return fx && cid ? { forex: { currencyId: cid, amount: -fx.forex, rate: fx.rate } } : {};
    };
    Object.assign(e, fxModel(le.forex));
    if (le.bills.length) {
      e.billAllocations = le.bills.map((b): BillAllocation => ({
        type: BILL_TYPES[b.type.toLowerCase()] ?? 'new',
        name: b.name,
        amount: round2(-b.amount),
        ...(b.creditPeriod ? { creditDays: b.creditPeriod } : {}),
        ...fxModel(b.forex),
      }));
    }
    const costs: CostAllocation[] = [];
    for (const c of le.costs) {
      for (const cc of c.centres)
        costs.push({ costCentreId: r.costCentre(cc.name, c.category), amount: round2(-cc.amount) });
    }
    if (costs.length) e.costAllocations = costs;
    if (le.bank) {
      const tt = TXN[le.bank.transactionType.toLowerCase()];
      if (tt) e.transactionType = tt;
      if (le.bank.instrumentNo) e.instrumentNo = le.bank.instrumentNo;
      if (le.bank.instrumentDate) e.instrumentDate = le.bank.instrumentDate;
      if (le.bank.bankDate) e.bankDate = le.bank.bankDate;
    }
    if (le.narration) e.narration = le.narration;
    ledgerEntries.push(e);
    for (const i of le.inventory) inventoryEntries.push(invToModel(i, base, r, ledgerId));
  }
  // Item-invoice inventory: the sales/purchase ledgers live inside the items.
  const derived = new Map<string, number>();
  for (const i of t.inventory) {
    const e = invToModel(i, base, r);
    inventoryEntries.push(e);
    for (const a of i.accounting) {
      const id = r.ledger(a.ledger);
      derived.set(id, round2((derived.get(id) ?? 0) - a.amount));
    }
  }
  if (derived.size) {
    const lines: LedgerEntry[] = [...derived].map(([ledgerId, amount]) => ({
      id: newId(),
      ledgerId,
      amount,
    }));
    const partyIdx = ledgerEntries.findIndex((_, idx) => t.ledgers[idx]!.isParty);
    const at = partyIdx >= 0 ? partyIdx + 1 : ledgerEntries.length ? 1 : 0;
    ledgerEntries.splice(at, 0, ...lines);
  }

  let mode: Voucher['mode'];
  const em = t.entryMode.toLowerCase();
  const nestedInv = t.ledgers.some((l) => l.inventory.length);
  if (INVOICE_BASES.has(base)) {
    if (em.startsWith('item')) mode = 'item-invoice';
    else if (em.startsWith('accounting')) mode = 'accounting-invoice';
    else if (em.startsWith('as voucher')) mode = 'as-voucher';
    else if (t.inventory.length) mode = 'item-invoice';
    else if (nestedInv) mode = 'as-voucher';
    else if (/invoice/i.test(t.view) || t.isInvoice) mode = 'accounting-invoice';
    else mode = 'as-voucher';
  } else if (ACCOUNTING.has(base)) mode = 'double-entry';
  else mode = 'inventory';

  const partyName = s(t.party);
  const party: NonNullable<Voucher['party']> = {};
  const dispatch: NonNullable<Voucher['dispatch']> = {};
  for (const [k, v] of Object.entries(t)) {
    if (!v || (Array.isArray(v) && !v.length)) continue;
    const val = Array.isArray(v) ? (v as string[]).join('\n') : s(v);
    if (k.startsWith('p.')) (party as Record<string, string>)[k.slice(2)] = val;
    else if (k.startsWith('d.')) (dispatch as Record<string, string>)[k.slice(2)] = val;
  }
  if (party.gstRegistrationType) party.gstRegistrationType = gstRegTypeOf(party.gstRegistrationType);
  if (!party.gstRegistrationType) delete party.gstRegistrationType;

  const v: Voucher = {
    ...prev,
    voucherTypeId,
    number: s(t.number),
    date: s(t.date),
    effectiveDate: t.effectiveDate && t.effectiveDate !== t.date ? s(t.effectiveDate) : undefined,
    reference: s(t.reference) || undefined,
    referenceDate: s(t.referenceDate) || undefined,
    narration: s(t.narration).replace(/\r\n/g, '\n') || undefined,
    partyLedgerId: partyName ? r.ledger(partyName) : null,
    mode,
    ledgerEntries,
    inventoryEntries,
    isOptional: Boolean(t.isOptional) || undefined,
    isCancelled: Boolean(t.isCancelled) || undefined,
    isPostDated: Boolean(t.isPostDated) || undefined,
    party: Object.keys(party).length ? party : undefined,
    dispatch: Object.keys(dispatch).length ? dispatch : undefined,
    eInvoice:
      t['e.irn'] || t['e.ackNo']
        ? {
            irn: s(t['e.irn']) || undefined,
            ackNo: s(t['e.ackNo']) || undefined,
            ackDate: s(t['e.ackDate']) || undefined,
          }
        : undefined,
    eWayBill: t['w.number'] ? { number: s(t['w.number']), date: s(t['w.date']) || undefined } : undefined,
  };
  return v;
}

/* ------------------------------------------------------------ from model --- */

export interface VoucherLayout {
  /** Item-invoice style: inventory at top level with accounting allocations. */
  topInventory: boolean;
  ledgerListTag: string;
  invListTag: string;
}

/** Ledger ids that are carried inside inventory entries (item invoices). */
function derivedLedgerIds(v: Voucher, layout: VoucherLayout): Set<string> {
  const out = new Set<string>();
  if (!layout.topInventory) return out;
  for (const e of v.inventoryEntries) if (e.ledgerId) out.add(e.ledgerId);
  return out;
}

/** Tally view of a forex amount (sign flipped like AMOUNT); {} when there is none (forex area). */
function fxTally(fx: ForexAmount | undefined, nm: Names): { forex?: V.TallyForex } {
  const symbol = fx && nm.currency ? nm.currency(fx.currencyId) : '';
  return fx && symbol ? { forex: { symbol, forex: round2(-fx.amount), rate: fx.rate } } : {};
}

/** AMOUNT text: the forex form when the entry has one (forex area). */
function amountText(x: { amount: number; forex?: V.TallyForex }): string {
  return x.forex ? V.fmtTallyForex(x.forex, x.amount) : V.fmtTallyAmount(x.amount);
}

function fxKey(fx: V.TallyForex | undefined): string {
  return fx ? `|fx:${lc(fx.symbol)}${round2(fx.forex)}@${roundTo(fx.rate, 6)}` : '';
}

export function voucherFromModel(v: Voucher, nm: Names, layout: VoucherLayout, base: VoucherBase): TVoucher {
  const derived = derivedLedgerIds(v, layout);
  const invOf = (e: InventoryEntry, listTag: string): TInv => {
    const unit = nm.unit(itemUnitId(e, nm));
    const signed = e.inward ? -e.amount : e.amount;
    return {
      listTag,
      item: nm.stockItem(e.stockItemId),
      deemedPositive: e.inward,
      rate: e.rate,
      rateUnit: e.perUnitId ? nm.unit(e.perUnitId) : unit,
      qty: e.qty,
      qtyUnit: unit,
      billedQty: e.billedQty ?? e.qty,
      discount: e.discountPct ?? 0,
      amount: round2(signed),
      decimals: nm.unitDecimals(itemUnitId(e, nm)),
      batches: [
        {
          godown: e.godownId ? nm.godown(e.godownId) : 'Main Location',
          batch: e.batch ?? '',
          qty: e.qty,
          billedQty: e.billedQty ?? e.qty,
          amount: round2(signed),
          tracking: e.trackingNo ?? '',
          orderNo: e.orderNo ?? '',
          dueDate: e.dueOn ?? '',
        },
      ],
      accounting:
        e.ledgerId && layout.topInventory ? [{ ledger: nm.ledger(e.ledgerId), amount: round2(signed) }] : [],
      description: e.description ? e.description.split('\n') : [],
    };
  };
  const ledgers: TLedger[] = [];
  for (const e of v.ledgerEntries) {
    if (derived.has(e.ledgerId)) continue;
    const nested = !layout.topInventory ? v.inventoryEntries.filter((i) => i.ledgerId === e.ledgerId) : [];
    ledgers.push({
      listTag: layout.ledgerListTag,
      ledger: nm.ledger(e.ledgerId),
      amount: round2(-e.amount),
      ...fxTally(e.forex, nm),
      isParty: Boolean(v.partyLedgerId && e.ledgerId === v.partyLedgerId),
      bills: (e.billAllocations ?? []).map((b) => ({
        name: b.name,
        type: BILL_TYPE_TEXT[b.type],
        amount: round2(-b.amount),
        creditPeriod: b.creditDays ?? 0,
        ...fxTally(b.forex, nm),
      })),
      bank:
        e.transactionType || e.instrumentNo || e.instrumentDate || e.bankDate
          ? {
              transactionType: e.transactionType ? TXN_TEXT[e.transactionType] : '',
              instrumentNo: e.instrumentNo ?? '',
              instrumentDate: e.instrumentDate ?? '',
              bankDate: e.bankDate ?? '',
            }
          : null,
      costs: costsFromModel(e.costAllocations ?? [], nm),
      inventory: nested.map((i) => invOf(i, 'INVENTORYALLOCATIONS.LIST')),
      narration: e.narration ?? '',
    });
  }
  const inventory = layout.topInventory
    ? v.inventoryEntries.map((e) => {
        let tag = layout.invListTag;
        if (base === 'Stock Journal' || base === 'Manufacturing Journal')
          tag = e.inward ? 'INVENTORYENTRIESIN.LIST' : 'INVENTORYENTRIESOUT.LIST';
        return invOf(e, tag);
      })
    : [];
  const t: TVoucher = {
    vchType: nm.voucherType(v.voucherTypeId),
    vchTypeName: nm.voucherType(v.voucherTypeId),
    date: v.date,
    effectiveDate: v.effectiveDate ?? v.date,
    number: v.number,
    reference: v.reference ?? '',
    referenceDate: v.referenceDate ?? '',
    narration: v.narration ?? '',
    party: v.partyLedgerId ? nm.ledger(v.partyLedgerId) : '',
    isOptional: Boolean(v.isOptional),
    isCancelled: Boolean(v.isCancelled),
    isPostDated: Boolean(v.isPostDated),
    ledgers,
    inventory,
    guid: v.tally?.guid ?? '',
    masterId: v.tally?.masterId ?? '',
    alterId: v.tally?.alterId ?? '',
    remoteId: v.tally?.remoteId ?? '',
    view: '',
    entryMode: '',
    isInvoice: v.mode === 'item-invoice' || v.mode === 'accounting-invoice',
  };
  for (const [k, val] of Object.entries(v.party ?? {})) {
    t[`p.${k}`] =
      k === 'gstRegistrationType'
        ? gstRegTypeText(val as never)
        : k.endsWith('ddress')
          ? s(val).split('\n').filter(Boolean)
          : s(val);
  }
  for (const [k, val] of Object.entries(v.dispatch ?? {})) t[`d.${k}`] = s(val);
  for (const f of HEADER)
    if (t[f.key] === undefined) t[f.key] = f.type === 'lines' ? [] : f.type === 'bool' ? false : '';
  t['e.irn'] = v.eInvoice?.irn ?? '';
  t['e.ackNo'] = v.eInvoice?.ackNo ?? '';
  t['e.ackDate'] = v.eInvoice?.ackDate ?? '';
  t['w.number'] = v.eWayBill?.number ?? '';
  t['w.date'] = v.eWayBill?.date ?? '';
  return t;
}

function itemUnitId(e: InventoryEntry, nm: Names): string | null {
  return nm.itemUnitId ? nm.itemUnitId(e.stockItemId) : (e.perUnitId ?? null);
}

function costsFromModel(costs: CostAllocation[], nm: Names): TCost[] {
  const byCat = new Map<string, TCost>();
  for (const c of costs) {
    const centre = nm.costCentre(c.costCentreId);
    const category = nm.costCentreCategory ? nm.costCentreCategory(c.costCentreId) : 'Primary Cost Category';
    let tc = byCat.get(category);
    if (!tc) {
      tc = { category, centres: [] };
      byCat.set(category, tc);
    }
    tc.centres.push({ name: centre, amount: round2(-c.amount) });
  }
  return [...byCat.values()];
}

/* --------------------------------------------------------------- compare --- */

const lc = (x: string) => x.trim().toLowerCase();

/** Maps a name as written in the original XML to the master's current Tally name. */
type Rn = (kind: string, name: string) => string;
const noRn: Rn = (_kind, name) => name;
function rnOf(ctx: WriteCtx): Rn {
  const m = ctx.renamed;
  return m && m.size ? (kind, name) => m.get(`${kind}|${lc(name)}`) ?? name : noRn;
}

function billKey(b: TBillAlloc[]): string {
  return b
    .map(
      (x) =>
        `${lc(x.name)}|${lc(x.type || 'new ref')}|${round2(x.amount)}|${x.creditPeriod || 0}${fxKey(x.forex)}`,
    )
    .join(';');
}
function bankKey(b: TBank | null): string {
  if (!b) return '';
  const k = `${lc(b.transactionType)}|${b.instrumentNo}|${b.instrumentDate}|${b.bankDate}`;
  return k === '|||' ? '' : k;
}
function costKey(c: TCost[], rn: Rn = noRn): string {
  return c
    .flatMap((x) => x.centres.map((cc) => `${lc(rn('costCentre', cc.name))}|${round2(cc.amount)}`))
    .sort()
    .join(';');
}
function invKey(i: TInv, rn: Rn = noRn): string {
  const b = i.batches[0];
  const acc = i.accounting[0];
  return [
    lc(rn('stockItem', i.item)),
    roundTo(i.qty, 4),
    roundTo(i.billedQty || i.qty, 4),
    roundTo(i.rate, 4),
    round2(Math.abs(i.amount)),
    i.deemedPositive === undefined ? (i.amount < 0 ? 'in' : 'out') : i.deemedPositive ? 'in' : 'out',
    roundTo(i.discount, 4),
    lc(rn('godown', b?.godown || 'Main Location')),
    lc(b?.batch ?? ''),
    lc(b?.tracking ?? ''),
    lc(rn('ledger', acc?.ledger ?? '')),
    i.description.join('\n').trim(),
  ].join('|');
}
function ledgerKey(l: TLedger, rn: Rn = noRn): string {
  return [
    lc(rn('ledger', l.ledger)),
    `${round2(l.amount)}${fxKey(l.forex)}`,
    billKey(l.bills),
    bankKey(l.bank),
    costKey(l.costs, rn),
    l.inventory.map((i) => invKey(i, rn)).join(';'),
  ].join('#');
}

/* ----------------------------------------------------------------- patch --- */

/**
 * Patch an original VOUCHER element so it matches `newT`. Everything we don't
 * model stays as it was.
 */
export function patchVoucher(el: XNode, oldT: TVoucher, newT: TVoucher, ctx: WriteCtx): void {
  const changed = patchFields(el, HEADER, oldT, newT, ctx);
  if (changed.includes('vchTypeName')) {
    if (attr(el, 'VCHTYPE') !== undefined) setAttr(el, 'VCHTYPE', s(newT.vchType));
  }
  if (changed.includes('party')) {
    // Tally mirrors the party name in a few places.
    for (const tag of ['PARTYNAME', 'BASICBASEPARTYNAME']) {
      const e = child(el, tag);
      if (e && lc(textOf(e)) === lc(s(oldT.party))) setText(e, s(newT.party));
    }
  }
  patchLedgerList(el, oldT.ledgers, newT.ledgers, ctx);
  patchInvList(el, oldT.inventory, newT.inventory, ctx, [...INV_LISTS]);
}

function patchLedgerList(parent: XNode, olds: TLedger[], news: TLedger[], ctx: WriteCtx): void {
  const rn = rnOf(ctx);
  reconcile(
    parent,
    olds,
    news,
    (x) => lc(x.ledger),
    (x) => ledgerKey(x),
    (o, n) => patchLedgerEntry(o.el!, o, n, ctx),
    (n, indent) => gen(ledgerNode(n), indent, ctx.unit, ctx.nl),
    ctx,
    (o) => lc(rn('ledger', o.ledger)),
    (o) => ledgerKey(o, rn),
  );
}

function patchInvList(parent: XNode, olds: TInv[], news: TInv[], ctx: WriteCtx, _tags: string[]): void {
  reconcile(
    parent,
    olds,
    news,
    (x) => `${lc(x.item)}|${x.listTag}`,
    (x) => invKey(x),
    (o, n) => patchInvEntry(o.el!, o, n, ctx),
    (n, indent) => gen(invNode(n), indent, ctx.unit, ctx.nl),
    ctx,
    (o) => `${lc(rnOf(ctx)('stockItem', o.item))}|${o.listTag}`,
    (o) => invKey(o, rnOf(ctx)),
  );
}

/**
 * Match new entries to old ones (same identity, in order). Unchanged entries keep
 * their element; changed ones are patched; extra old ones are removed; new ones
 * are generated. If the order changed, the elements are re-laid in the new order
 * where the first old one stood.
 */
function reconcile<O extends { el?: XNode }, N>(
  parent: XNode,
  olds: O[],
  news: N[],
  ident: (x: O | N) => string,
  key: (x: O | N) => string,
  patch: (o: O, n: N) => void,
  generate: (n: N, indent: string) => string,
  ctx: WriteCtx,
  /** Identity / key of an OLD entry for matching (names mapped through renames). */
  oldIdent: (o: O) => string = ident,
  oldKey: (o: O) => string = key,
): void {
  const used = new Set<number>();
  const oKeys = olds.map(oldKey);
  const oIdents = olds.map(oldIdent);
  const match: (number | -1)[] = news.map((n) => {
    // Exact match first, then same identity.
    const k = key(n);
    let idx = oKeys.findIndex((ok, i) => !used.has(i) && ok === k);
    const id = ident(n);
    if (idx < 0) idx = oIdents.findIndex((oi, i) => !used.has(i) && oi === id);
    if (idx >= 0) used.add(idx);
    return idx;
  });
  const inOrder =
    match.every((m) => m >= 0) &&
    used.size === olds.length &&
    match.every((m, i) => i === 0 || m > match[i - 1]!);
  // Patch matched entries.
  news.forEach((n, i) => {
    const m = match[i]!;
    if (m >= 0 && key(olds[m]!) !== key(n)) patch(olds[m]!, n);
  });
  if (inOrder) return;
  // Re-lay: remove all old elements, then insert the new sequence at the first old position.
  const firstOld = olds[0]?.el;
  let anchor = firstOld ? parent.items.indexOf(firstOld) : -1;
  let ws: string;
  if (
    anchor > 0 &&
    typeof parent.items[anchor - 1] === 'string' &&
    /^\s*$/.test(parent.items[anchor - 1] as string)
  ) {
    ws = parent.items[anchor - 1] as string;
    anchor -= 1;
  } else ws = childIndent(parent, ctx.unit, ctx.nl);
  for (const o of olds) if (o.el) removeChild(parent, o.el);
  const indent = ws.replace(/^[\r\n]+/, '');
  const seq: (XNode | string)[] = [];
  news.forEach((n, i) => {
    const m = match[i]!;
    seq.push(ws, m >= 0 && olds[m]!.el ? olds[m]!.el! : generate(n, indent));
  });
  if (anchor < 0) {
    for (let i = 1; i < seq.length; i += 2) insertChild(parent, seq[i] as string, ws, ctx.nl);
    // insertChild only takes raw strings; old elements are never re-laid without an anchor.
    return;
  }
  parent.items.splice(anchor, 0, ...seq);
  markDirty(parent);
}

function setChildText(el: XNode, tag: string, value: string, ctx: WriteCtx): void {
  const c = child(el, tag);
  if (c) setText(c, value);
  else if (value) appendGenerated(el, { tag, text: value }, ctx);
}

function patchLedgerEntry(el: XNode, o: TLedger, n: TLedger, ctx: WriteCtx): void {
  if (lc(o.ledger) !== lc(n.ledger)) setChildText(el, 'LEDGERNAME', n.ledger, ctx);
  if (round2(o.amount) !== round2(n.amount)) {
    setChildText(el, 'AMOUNT', amountText(n), ctx);
    setChildText(el, 'ISDEEMEDPOSITIVE', V.yesNo(n.amount < 0), ctx);
    const dp = child(el, 'ISLASTDEEMEDPOSITIVE');
    if (dp) setText(dp, V.yesNo(n.amount < 0));
  } else if (n.forex && fxKey(o.forex) !== fxKey(n.forex)) {
    // Same rupees, other forex amount / rate (forex area); a model without forex leaves the text as it was.
    setChildText(el, 'AMOUNT', amountText(n), ctx);
  }
  if (billKey(o.bills) !== billKey(n.bills)) {
    reconcile(
      el,
      o.bills,
      n.bills,
      (x) => lc(x.name),
      (x) => billKey([x]),
      (ob, nb) => {
        if (ob.name !== nb.name) setChildText(ob.el!, 'NAME', nb.name, ctx);
        if (lc(ob.type) !== lc(nb.type)) setChildText(ob.el!, 'BILLTYPE', nb.type, ctx);
        if (round2(ob.amount) !== round2(nb.amount) || (nb.forex && fxKey(ob.forex) !== fxKey(nb.forex)))
          setChildText(ob.el!, 'AMOUNT', amountText(nb), ctx);
        if ((ob.creditPeriod || 0) !== (nb.creditPeriod || 0))
          setChildText(ob.el!, 'BILLCREDITPERIOD', nb.creditPeriod ? `${nb.creditPeriod} Days` : '', ctx);
      },
      (nb, indent) => gen(billAllocNode(nb), indent, ctx.unit, ctx.nl),
      ctx,
    );
  }
  if (bankKey(o.bank) !== bankKey(n.bank)) {
    const b = child(el, 'BANKALLOCATIONS.LIST');
    if (b && n.bank) {
      setChildText(b, 'TRANSACTIONTYPE', n.bank.transactionType, ctx);
      setChildText(b, 'INSTRUMENTNUMBER', n.bank.instrumentNo, ctx);
      setChildText(b, 'INSTRUMENTDATE', V.fmtTallyDate(n.bank.instrumentDate), ctx);
      setChildText(b, 'BANKERSDATE', V.fmtTallyDate(n.bank.bankDate), ctx);
    } else if (b) removeChild(el, b);
    else if (n.bank) appendGenerated(el, bankNode(n.bank, n.amount), ctx);
  } else if (round2(o.amount) !== round2(n.amount)) {
    const b = child(el, 'BANKALLOCATIONS.LIST');
    const amt = b ? child(b, 'AMOUNT') : undefined;
    if (amt) setText(amt, V.fmtTallyAmount(n.amount));
  }
  if (costKey(o.costs) !== costKey(n.costs)) {
    for (const c of [
      ...children(el, 'CATEGORYALLOCATIONS.LIST'),
      ...children(el, 'COSTCENTREALLOCATIONS.LIST'),
    ])
      removeChild(el, c);
    for (const c of n.costs) appendGenerated(el, costNode(c), ctx);
  }
  if (o.inventory.length || n.inventory.length) {
    reconcile(
      el,
      o.inventory,
      n.inventory,
      (x) => lc(x.item),
      (x) => invKey(x),
      (oi, ni) => patchInvEntry(oi.el!, oi, ni, ctx),
      (ni, indent) => gen(invNode(ni), indent, ctx.unit, ctx.nl),
      ctx,
      (o) => lc(rnOf(ctx)('stockItem', o.item)),
      (o) => invKey(o, rnOf(ctx)),
    );
  }
}

function patchInvEntry(el: XNode, o: TInv, n: TInv, ctx: WriteCtx): void {
  if (lc(o.item) !== lc(n.item)) setChildText(el, 'STOCKITEMNAME', n.item, ctx);
  const oIn = o.deemedPositive ?? o.amount < 0;
  if (oIn !== n.deemedPositive && child(el, 'ISDEEMEDPOSITIVE'))
    setChildText(el, 'ISDEEMEDPOSITIVE', V.yesNo(Boolean(n.deemedPositive)), ctx);
  if (roundTo(o.rate, 4) !== roundTo(n.rate, 4) || lc(o.rateUnit) !== lc(n.rateUnit))
    setChildText(el, 'RATE', V.fmtTallyRate(n.rate, n.rateUnit), ctx);
  if (roundTo(o.discount, 4) !== roundTo(n.discount, 4))
    setChildText(el, 'DISCOUNT', n.discount ? V.fmtTallyNumber(n.discount) : '', ctx);
  if (round2(o.amount) !== round2(n.amount)) setChildText(el, 'AMOUNT', V.fmtTallyAmount(n.amount), ctx);
  if (roundTo(o.qty, 4) !== roundTo(n.qty, 4) || lc(o.qtyUnit) !== lc(n.qtyUnit))
    setChildText(el, 'ACTUALQTY', V.fmtTallyQty(n.qty, n.qtyUnit, n.decimals ?? 0), ctx);
  if (roundTo(o.billedQty, 4) !== roundTo(n.billedQty, 4) || lc(o.qtyUnit) !== lc(n.qtyUnit))
    setChildText(el, 'BILLEDQTY', V.fmtTallyQty(n.billedQty, n.qtyUnit, n.decimals ?? 0), ctx);
  if (o.description.join('\n').trim() !== n.description.join('\n').trim()) {
    const d = child(el, 'BASICUSERDESCRIPTION.LIST');
    if (d) removeChild(el, d);
    if (n.description.length)
      appendGenerated(
        el,
        {
          tag: 'BASICUSERDESCRIPTION.LIST',
          attrs: [['TYPE', 'String']],
          children: n.description.map((x) => ({ tag: 'BASICUSERDESCRIPTION', text: x })),
        },
        ctx,
      );
  }
  // Batch allocation (godown / batch / qty / value).
  const ob = o.batches;
  const nb = n.batches[0]!;
  const batchSame =
    ob.length >= 1 &&
    lc(ob[0]!.godown || 'main location') === lc(nb.godown || 'main location') &&
    lc(ob[0]!.batch) === lc(nb.batch) &&
    lc(ob[0]!.tracking) === lc(nb.tracking) &&
    roundTo(o.qty, 4) === roundTo(n.qty, 4) &&
    round2(o.amount) === round2(n.amount);
  if (!batchSame) {
    if (ob.length === 1 && ob[0]!.el) {
      const b = ob[0]!.el;
      if (lc(ob[0]!.godown) !== lc(nb.godown)) {
        setChildText(b, 'GODOWNNAME', nb.godown, ctx);
        const dest = child(b, 'DESTINATIONGODOWNNAME');
        if (dest && lc(textOf(dest)) === lc(ob[0]!.godown)) setText(dest, nb.godown);
      }
      if (lc(ob[0]!.batch) !== lc(nb.batch)) setChildText(b, 'BATCHNAME', nb.batch || 'Primary Batch', ctx);
      if (lc(ob[0]!.tracking) !== lc(nb.tracking))
        setChildText(b, 'TRACKINGNUMBER', nb.tracking || '\u0004 Not Applicable', ctx);
      if (round2(ob[0]!.amount) !== round2(nb.amount))
        setChildText(b, 'AMOUNT', V.fmtTallyAmount(nb.amount), ctx);
      if (roundTo(ob[0]!.qty, 4) !== roundTo(nb.qty, 4))
        setChildText(b, 'ACTUALQTY', V.fmtTallyQty(nb.qty, n.qtyUnit, n.decimals ?? 0), ctx);
      if (roundTo(ob[0]!.billedQty, 4) !== roundTo(nb.billedQty, 4))
        setChildText(b, 'BILLEDQTY', V.fmtTallyQty(nb.billedQty, n.qtyUnit, n.decimals ?? 0), ctx);
    } else {
      for (const b of children(el, 'BATCHALLOCATIONS.LIST')) removeChild(el, b);
      appendGenerated(el, batchNode(nb, n), ctx);
    }
  }
  // Accounting allocation (sales / purchase ledger of the item).
  const oa = o.accounting;
  const na = n.accounting;
  const accSame =
    oa.length === na.length &&
    oa.every((a, i) => lc(a.ledger) === lc(na[i]!.ledger) && round2(a.amount) === round2(na[i]!.amount));
  if (!accSame) {
    if (oa.length === 1 && na.length === 1 && oa[0]!.el) {
      const a = oa[0]!.el;
      if (lc(oa[0]!.ledger) !== lc(na[0]!.ledger)) setChildText(a, 'LEDGERNAME', na[0]!.ledger, ctx);
      if (round2(oa[0]!.amount) !== round2(na[0]!.amount)) {
        setChildText(a, 'AMOUNT', V.fmtTallyAmount(na[0]!.amount), ctx);
        const dp = child(a, 'ISDEEMEDPOSITIVE');
        if (dp) setText(dp, V.yesNo(na[0]!.amount < 0));
      }
    } else {
      for (const a of children(el, 'ACCOUNTINGALLOCATIONS.LIST')) removeChild(el, a);
      for (const a of na) appendGenerated(el, accountingNode(a), ctx);
    }
  }
}

/* -------------------------------------------------------------- generate --- */

function billAllocNode(b: TBillAlloc): GNode {
  return {
    tag: 'BILLALLOCATIONS.LIST',
    children: [
      { tag: 'NAME', text: b.name },
      b.creditPeriod ? { tag: 'BILLCREDITPERIOD', text: `${b.creditPeriod} Days` } : null,
      { tag: 'BILLTYPE', text: b.type || 'New Ref' },
      { tag: 'AMOUNT', text: amountText(b) },
    ],
  };
}

function bankNode(b: TBank, amount: number): GNode {
  return {
    tag: 'BANKALLOCATIONS.LIST',
    children: [
      b.instrumentDate ? { tag: 'DATE', text: V.fmtTallyDate(b.instrumentDate) } : null,
      b.instrumentDate ? { tag: 'INSTRUMENTDATE', text: V.fmtTallyDate(b.instrumentDate) } : null,
      { tag: 'TRANSACTIONTYPE', text: b.transactionType || 'Cheque' },
      b.instrumentNo ? { tag: 'INSTRUMENTNUMBER', text: b.instrumentNo } : null,
      b.bankDate ? { tag: 'BANKERSDATE', text: V.fmtTallyDate(b.bankDate) } : null,
      { tag: 'AMOUNT', text: V.fmtTallyAmount(amount) },
    ],
  };
}

function costNode(c: TCost): GNode {
  return {
    tag: 'CATEGORYALLOCATIONS.LIST',
    children: [
      { tag: 'CATEGORY', text: c.category || 'Primary Cost Category' },
      { tag: 'ISDEEMEDPOSITIVE', text: V.yesNo((c.centres[0]?.amount ?? 0) < 0) },
      ...c.centres.map((cc) => ({
        tag: 'COSTCENTREALLOCATIONS.LIST',
        children: [
          { tag: 'NAME', text: cc.name },
          { tag: 'AMOUNT', text: V.fmtTallyAmount(cc.amount) },
        ],
      })),
    ],
  };
}

function batchNode(b: TBatch, i: TInv): GNode {
  return {
    tag: 'BATCHALLOCATIONS.LIST',
    children: [
      { tag: 'GODOWNNAME', text: b.godown || 'Main Location' },
      { tag: 'BATCHNAME', text: b.batch || 'Primary Batch' },
      { tag: 'DESTINATIONGODOWNNAME', text: b.godown || 'Main Location' },
      { tag: 'TRACKINGNUMBER', text: b.tracking || '\u0004 Not Applicable' },
      b.orderNo ? { tag: 'ORDERNO', text: b.orderNo } : null,
      b.dueDate ? { tag: 'ORDERDUEDATE', text: V.fmtTallyDate(b.dueDate) } : null,
      { tag: 'AMOUNT', text: V.fmtTallyAmount(b.amount) },
      { tag: 'ACTUALQTY', text: V.fmtTallyQty(b.qty, i.qtyUnit, i.decimals ?? 0) },
      { tag: 'BILLEDQTY', text: V.fmtTallyQty(b.billedQty, i.qtyUnit, i.decimals ?? 0) },
    ],
  };
}

function accountingNode(a: { ledger: string; amount: number }): GNode {
  return {
    tag: 'ACCOUNTINGALLOCATIONS.LIST',
    children: [
      { tag: 'LEDGERNAME', text: a.ledger },
      { tag: 'ISDEEMEDPOSITIVE', text: V.yesNo(a.amount < 0) },
      { tag: 'AMOUNT', text: V.fmtTallyAmount(a.amount) },
    ],
  };
}

function invNode(i: TInv): GNode {
  return {
    tag: i.listTag,
    children: [
      i.description.length
        ? {
            tag: 'BASICUSERDESCRIPTION.LIST',
            attrs: [['TYPE', 'String']],
            children: i.description.map((x) => ({ tag: 'BASICUSERDESCRIPTION', text: x })),
          }
        : null,
      { tag: 'STOCKITEMNAME', text: i.item },
      { tag: 'ISDEEMEDPOSITIVE', text: V.yesNo(Boolean(i.deemedPositive)) },
      i.rate ? { tag: 'RATE', text: V.fmtTallyRate(i.rate, i.rateUnit) } : null,
      i.discount ? { tag: 'DISCOUNT', text: V.fmtTallyNumber(i.discount) } : null,
      { tag: 'AMOUNT', text: V.fmtTallyAmount(i.amount) },
      { tag: 'ACTUALQTY', text: V.fmtTallyQty(i.qty, i.qtyUnit, i.decimals ?? 0) },
      { tag: 'BILLEDQTY', text: V.fmtTallyQty(i.billedQty, i.qtyUnit, i.decimals ?? 0) },
      ...i.batches.map((b) => batchNode(b, i)),
      ...i.accounting.map(accountingNode),
    ],
  };
}

function ledgerNode(l: TLedger): GNode {
  return {
    tag: l.listTag,
    children: [
      l.narration ? { tag: 'NARRATION', text: l.narration } : null,
      { tag: 'LEDGERNAME', text: l.ledger },
      { tag: 'ISDEEMEDPOSITIVE', text: V.yesNo(l.amount < 0) },
      { tag: 'ISPARTYLEDGER', text: V.yesNo(l.isParty) },
      { tag: 'AMOUNT', text: amountText(l) },
      ...l.bills.map(billAllocNode),
      l.bank ? bankNode(l.bank, l.amount) : null,
      ...l.costs.map(costNode),
      ...l.inventory.map(invNode),
    ],
  };
}

/** A fresh VOUCHER element (TallyPrime layout). */
export function genVoucher(
  t: TVoucher,
  v: Voucher,
  action: string | null,
  remoteId: string,
  layout: VoucherLayout,
): GNode {
  const view =
    layout.topInventory || v.mode === 'accounting-invoice'
      ? 'Invoice Voucher View'
      : 'Accounting Voucher View';
  const attrs: [string, string][] = [];
  if (remoteId) attrs.push(['REMOTEID', remoteId]);
  attrs.push(['VCHTYPE', s(t.vchType)]);
  if (action) attrs.push(['ACTION', action]);
  attrs.push(['OBJVIEW', view]);
  const header: GNode[] = [];
  const lines = (k: string, listTag: string, item: string) => {
    const arr = (t[k] as string[] | undefined) ?? [];
    if (arr.length)
      header.push({
        tag: listTag,
        attrs: [['TYPE', 'String']],
        children: arr.map((x) => ({ tag: item, text: x })),
      });
  };
  lines('p.address', 'ADDRESS.LIST', 'ADDRESS');
  lines('p.consigneeAddress', 'BASICBUYERADDRESS.LIST', 'BASICBUYERADDRESS');
  const txt = (tag: string, val: unknown) => {
    const x = s(val);
    if (x) header.push({ tag, text: x });
  };
  txt('DATE', V.fmtTallyDate(s(t.date)));
  if (t.referenceDate) txt('REFERENCEDATE', V.fmtTallyDate(s(t.referenceDate)));
  if (t.guid) txt('GUID', s(t.guid));
  txt('GSTREGISTRATIONTYPE', t['p.gstRegistrationType']);
  txt('STATENAME', t['p.state']);
  txt('NARRATION', t.narration);
  txt('COUNTRYOFRESIDENCE', t['p.country']);
  txt('PARTYGSTIN', t['p.gstin']);
  txt('PLACEOFSUPPLY', t['p.placeOfSupply']);
  txt('PARTYNAME', t.party);
  txt('VOUCHERTYPENAME', t.vchType);
  txt('REFERENCE', t.reference);
  txt('PARTYLEDGERNAME', t.party);
  txt('VOUCHERNUMBER', t.number);
  txt('BASICBASEPARTYNAME', t.party);
  txt('PARTYMAILINGNAME', t['p.name']);
  txt('BASICBUYERNAME', t['p.consigneeName']);
  txt('CONSIGNEESTATENAME', t['p.consigneeState']);
  txt('CONSIGNEEGSTIN', t['p.consigneeGstin']);
  txt('BASICSHIPDOCUMENTNO', t['d.dispatchDocNo']);
  txt('BASICSHIPPEDBY', t['d.dispatchedThrough']);
  txt('BASICFINALDESTINATION', t['d.destination']);
  txt('BILLOFLADINGNO', t['d.billOfLading']);
  txt('BASICSHIPVESSELNO', t['d.vehicleNo']);
  txt('BASICDUEDATEOFPYMT', t['d.modeOfPayment']);
  txt('BASICORDERREF', t['d.otherReferences']);
  header.push({ tag: 'PERSISTEDVIEW', text: view });
  if (v.mode === 'item-invoice' || v.mode === 'accounting-invoice' || v.mode === 'as-voucher')
    header.push({
      tag: 'VCHENTRYMODE',
      text:
        v.mode === 'item-invoice'
          ? 'Item Invoice'
          : v.mode === 'accounting-invoice'
            ? 'Accounting Invoice'
            : 'As Voucher',
    });
  txt('EFFECTIVEDATE', V.fmtTallyDate(s(t.effectiveDate || t.date)));
  header.push({ tag: 'ISINVOICE', text: V.yesNo(Boolean(t.isInvoice)) });
  header.push({ tag: 'ISOPTIONAL', text: V.yesNo(Boolean(t.isOptional)) });
  header.push({ tag: 'ISCANCELLED', text: V.yesNo(Boolean(t.isCancelled)) });
  header.push({ tag: 'ISPOSTDATED', text: V.yesNo(Boolean(t.isPostDated)) });
  if (t['e.irn']) txt('IRN', t['e.irn']);
  if (t['e.ackNo']) txt('IRNACKNO', t['e.ackNo']);
  if (t['e.ackDate']) txt('IRNACKDATE', V.fmtTallyDate(s(t['e.ackDate'])));
  return {
    tag: 'VOUCHER',
    attrs,
    children: [...header, ...t.inventory.map(invNode), ...t.ledgers.map(ledgerNode)],
  };
}

/** Default layout of a voucher we generate from scratch. */
export function defaultLayout(v: Voucher, base: VoucherBase): VoucherLayout {
  const top =
    v.mode === 'item-invoice' ||
    (v.mode === 'inventory' && v.inventoryEntries.length > 0) ||
    (!ACCOUNTING.has(base) && v.inventoryEntries.length > 0);
  return {
    topInventory: top,
    ledgerListTag: top || v.mode === 'accounting-invoice' ? 'LEDGERENTRIES.LIST' : 'ALLLEDGERENTRIES.LIST',
    invListTag: 'ALLINVENTORYENTRIES.LIST',
  };
}

/** Layout of an original element (so a patched voucher keeps Tally's structure). */
export function layoutOf(t: TVoucher, v: Voucher, base: VoucherBase): VoucherLayout {
  const d = defaultLayout(v, base);
  const nested = t.ledgers.some((l) => l.inventory.length > 0);
  return {
    topInventory: t.inventory.length > 0 ? true : nested ? false : d.topInventory,
    ledgerListTag: t.ledgers[0]?.listTag ?? d.ledgerListTag,
    invListTag:
      t.inventory.find(
        (i) => i.listTag === 'ALLINVENTORYENTRIES.LIST' || i.listTag === 'INVENTORYENTRIES.LIST',
      )?.listTag ?? d.invListTag,
  };
}

export { at };
