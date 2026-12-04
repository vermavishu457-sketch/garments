/**
 * Job Work — TallyPrime "Job Order Processing" (F11 → Enable Job Order Processing).
 *
 * OUT (we are the principal; e.g. fabric goes to a stitching unit and comes back as shirts):
 *   Job Work Out Order   finished goods to receive (+ the components to send: from the item's BoM
 *                        or entered), job worker = party, job worker's godown ("Our stock with
 *                        third party": still our stock, counted in closing stock)
 *   Material Out         components: 'issue' (out of our godown) + 'issue-in' (into the job
 *                        worker's godown) — a transfer, closing stock unchanged
 *   Material In          finished goods 'receive' (into our godown) + components 'consume'd at the
 *                        job worker's godown (per the order / BoM), unused components 'return'
 *                        (+ 'return-out' of the job worker's godown), 'scrap' / by-products
 *
 * IN (we are the job worker; mirror flow):
 *   Job Work In Order    finished goods to deliver (+ the principal's components to receive),
 *                        principal's godown ("Third party stock with us": NOT our stock)
 *   Material In          the principal's material 'receive'd into that godown
 *   Material Out         finished goods 'produce'd and 'deliver'ed at the principal's godown,
 *                        the principal's material 'consume'd, unused material 'return'ed
 *
 * Every leg is an ordinary inventory entry with `inward` and `jobRole`, so the stock engine
 * (books.ts) needs no special case except leaving "Third party stock with us" godowns out of
 * item totals. Reports aggregate the legs per order in ONE memoised pass over the vouchers.
 */
import { GST_STATE_CODES } from '../defaults';
import { addDays, round2, roundTo } from '../format';
import { newId } from '../ids';
import type {
  InventoryEntry,
  ISODate,
  JobWorkComponent,
  JobWorkRole,
  TallyRecord,
  VoucherBase,
  VoucherType,
} from '../types';
import type { TallyStore } from '../store/store';
import type { Books } from './books';
import { gstRateOf, hsnOf, isIntraState, stateFromGstin } from './gst';

type R<K extends TallyRecord['kind']> = TallyRecord<K>;

/** Out: we send material to a job worker. In: we do job work for a principal. */
export type JobKind = 'out' | 'in';

export const JOB_ORDER_BASE: Record<JobKind, VoucherBase> = {
  out: 'Job Work Out Order',
  in: 'Job Work In Order',
};

/** The four voucher types F11 "Enable Job Order Processing" brings in. */
export const JOB_WORK_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Job Work Out Order',
  'Job Work In Order',
  'Material Out',
  'Material In',
]);

const ABBR: Partial<Record<VoucherBase, string>> = {
  'Job Work Out Order': 'JWO Ord',
  'Job Work In Order': 'JWI Ord',
  'Material Out': 'Mat Out',
  'Material In': 'Mat In',
};

/** Order kind of a Job Work Order base (null for any other base). */
export function orderKindOf(base: VoucherBase): JobKind | null {
  if (base === 'Job Work Out Order') return 'out';
  if (base === 'Job Work In Order') return 'in';
  return null;
}

/** Is this voucher a Job Work Out / In Order? */
export function isJobOrder(books: Books, v: R<'voucher'>): boolean {
  return orderKindOf(books.baseOf(v)) !== null;
}

/**
 * F11 "Enable Job Order Processing": the predefined Job Work Out/In Order and Material Out/In
 * voucher types, activated (or created when a company — e.g. one imported from Tally XML —
 * lacks them). Returns the records to put.
 */
export function jobWorkVoucherTypesToActivate(store: TallyStore, companyId: string): R<'voucherType'>[] {
  const types = store.list(companyId, 'voucherType');
  const out: R<'voucherType'>[] = [];
  for (const base of JOB_WORK_BASES) {
    const mine = types.filter((t) => t.data.base === base);
    if (mine.some((t) => t.data.isActive)) continue;
    const predefined = mine.find((t) => t.data.reserved || t.data.name === base);
    if (predefined) {
      out.push({ ...predefined, data: { ...predefined.data, isActive: true } });
      continue;
    }
    if (types.some((t) => t.data.name.toLowerCase() === base.toLowerCase())) continue;
    const data: VoucherType = {
      name: base,
      base,
      abbreviation: ABBR[base] ?? base,
      isActive: true,
      numbering: 'automatic',
      startingNumber: 1,
      useEffectiveDates: false,
      allowZeroValued: false,
      isOptionalByDefault: false,
      commonNarration: true,
      printAfterSave: false,
      reserved: true,
    };
    out.push({
      id: newId(),
      companyId,
      kind: 'voucherType',
      data,
      deleted: false,
      updatedAt: new Date().toISOString(),
    });
  }
  return out;
}

/* ------------------------------------------------------------ components -- */

/** Quantity rounded to the item's unit decimals (at least 2, like the BoM fill). */
export function roundQty(books: Books, itemId: string, qty: number): number {
  const decimals = Math.max(books.unitDecimals(books.stockItems.get(itemId)?.data.unitId), 2);
  return roundTo(qty, decimals);
}

/** Cost rate of an item on a date (average cost, else standard / opening rate). */
export function costRateOf(books: Books, itemId: string, date: ISODate, godownId?: string | null): number {
  const item = books.stockItems.get(itemId)?.data;
  const rate =
    (godownId !== undefined ? books.stockBalance(itemId, date, godownId).rate : 0) ||
    books.stockBalance(itemId, date).rate ||
    item?.standardCost ||
    item?.openingRate ||
    0;
  return round2(rate);
}

/** Components of an order line from the finished item's Bill of Materials (null: no BoM). */
export function componentsFromBom(
  books: Books,
  entryId: string,
  itemId: string,
  qty: number,
): JobWorkComponent[] | null {
  const bom = books.stockItems.get(itemId)?.data.bom;
  if (!bom || !bom.components.length || !(qty > 0)) return null;
  const per = bom.unitQty > 0 ? bom.unitQty : 1;
  const out: JobWorkComponent[] = [];
  for (const c of bom.components) {
    if (!c.stockItemId || !(c.qty > 0) || !books.stockItems.has(c.stockItemId)) continue;
    out.push({
      id: newId(),
      entryId,
      stockItemId: c.stockItemId,
      qty: roundQty(books, c.stockItemId, (c.qty * qty) / per),
      type: 'component',
    });
  }
  return out;
}

/** Component quantity needed per ONE unit of a finished item of an order. */
export interface ComponentRatio {
  finishedId: string;
  componentId: string;
  perUnit: number;
}

/**
 * Per-unit component ratios of an order: each component of a finished line ÷ that line's
 * ordered quantity, summed by (finished item, component). Components whose line is gone
 * belong to the first finished line. Scrap / by-product lines are not consumption.
 */
export function orderRatios(order: R<'voucher'>): ComponentRatio[] {
  const entries = order.data.inventoryEntries.filter((e) => e.stockItemId);
  if (!entries.length) return [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out = new Map<string, ComponentRatio>();
  for (const c of order.data.jobWork?.components ?? []) {
    if (c.type && c.type !== 'component') continue;
    if (!c.stockItemId || !(c.qty > 0)) continue;
    const fg = byId.get(c.entryId) ?? entries[0]!;
    if (!(fg.qty > 0)) continue;
    const key = `${fg.stockItemId}|${c.stockItemId}`;
    const prev = out.get(key);
    const perUnit = c.qty / fg.qty;
    if (prev) prev.perUnit += perUnit;
    else out.set(key, { finishedId: fg.stockItemId, componentId: c.stockItemId, perUnit });
  }
  // Several lines of the same finished item: average the ratio over their ordered quantity.
  const fgQty = new Map<string, { lines: number }>();
  for (const e of entries) fgQty.set(e.stockItemId, { lines: (fgQty.get(e.stockItemId)?.lines ?? 0) + 1 });
  return [...out.values()].map((r) => {
    const lines = fgQty.get(r.finishedId)?.lines ?? 1;
    if (lines <= 1) return r;
    // Weighted: Σ component qty ÷ Σ ordered qty of that finished item.
    let comp = 0;
    let fg = 0;
    for (const e of entries) if (e.stockItemId === r.finishedId) fg += e.qty;
    for (const c of order.data.jobWork?.components ?? []) {
      if ((c.type && c.type !== 'component') || c.stockItemId !== r.componentId) continue;
      const line = byId.get(c.entryId) ?? entries[0]!;
      if (line.stockItemId === r.finishedId) comp += c.qty;
    }
    return { ...r, perUnit: fg > 0 ? comp / fg : r.perUnit };
  });
}

/**
 * Components consumed for `qty` of a finished item against an order (order ratios, else the
 * item's BoM). Returned by component item id.
 */
export function consumptionFor(
  books: Books,
  order: R<'voucher'> | null | undefined,
  finishedId: string,
  qty: number,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!(qty > 0)) return out;
  const ratios = order ? orderRatios(order).filter((r) => r.finishedId === finishedId) : [];
  if (ratios.length) {
    for (const r of ratios) out.set(r.componentId, (out.get(r.componentId) ?? 0) + r.perUnit * qty);
  } else {
    const bom = books.stockItems.get(finishedId)?.data.bom;
    if (bom?.components.length) {
      const per = bom.unitQty > 0 ? bom.unitQty : 1;
      for (const c of bom.components) {
        if (!c.stockItemId || !(c.qty > 0)) continue;
        out.set(c.stockItemId, (out.get(c.stockItemId) ?? 0) + (c.qty * qty) / per);
      }
    }
  }
  for (const [k, v] of out) out.set(k, roundQty(books, k, v));
  return out;
}

/* ------------------------------------------------------------ voucher legs -- */

/** One line the user entered (item grid) or a consumption line. */
export interface JobLineInput {
  /** Entry id of the line's main leg (the second leg, if any, gets `${id}~jw`). */
  id: string;
  itemId: string;
  /** The line's godown (ours for OUT; the principal's for IN). */
  godownId: string | null;
  qty: number;
  rate: number;
  amount: number;
  perUnitId?: string | null;
  /** Fields of an existing entry this screen does not edit (batch …). */
  keep?: Partial<InventoryEntry>;
}

export interface JobVoucherInput {
  base: 'Material Out' | 'Material In';
  /** Kind of the order the voucher is against (null: no order). */
  kind: JobKind | null;
  order?: R<'voucher'> | null;
  /** Job worker's godown (OUT) / principal's godown (IN). */
  jobGodownId: string | null;
  /** Voucher number (tracking no. on the legs). */
  number: string;
  lines: JobLineInput[];
  consumption: JobLineInput[];
}

/** Item ids of the finished goods / components of an order. */
export function orderItems(order: R<'voucher'> | null | undefined): {
  finished: Set<string>;
  components: Set<string>;
} {
  const finished = new Set<string>();
  const components = new Set<string>();
  if (!order) return { finished, components };
  for (const e of order.data.inventoryEntries) if (e.stockItemId) finished.add(e.stockItemId);
  for (const c of order.data.jobWork?.components ?? [])
    if (c.stockItemId && (!c.type || c.type === 'component')) components.add(c.stockItemId);
  return { finished, components };
}

/** Role (and direction) of a line the user entered in a Material In / Out voucher. */
export function lineRole(
  base: 'Material Out' | 'Material In',
  kind: JobKind | null,
  itemId: string,
  order?: R<'voucher'> | null,
): JobWorkRole {
  const { finished, components } = orderItems(order);
  if (base === 'Material Out') {
    if (kind === 'in') return components.has(itemId) && !finished.has(itemId) ? 'return' : 'deliver';
    return 'issue';
  }
  if (kind === 'out') {
    if (finished.has(itemId)) return 'receive';
    if (components.has(itemId)) return 'return';
    return 'scrap';
  }
  return 'receive';
}

const INWARD: Record<JobWorkRole, boolean> = {
  issue: false,
  'issue-in': true,
  receive: true,
  consume: false,
  return: true,
  'return-out': false,
  scrap: true,
  produce: true,
  deliver: false,
};

/** Direction of a leg (a 'return' goes out of a Material Out, into a Material In). */
export function roleInward(role: JobWorkRole, base: VoucherBase): boolean {
  if (role === 'return') return base === 'Material In';
  return INWARD[role];
}

/** The stock legs (inventory entries) a Material In / Out voucher saves. */
export function jobLegs(input: JobVoucherInput): InventoryEntry[] {
  const { base, kind, order, jobGodownId } = input;
  const orderNo = order?.data.number;
  const leg = (
    l: JobLineInput,
    role: JobWorkRole,
    godownId: string | null,
    id = l.id,
    keep = true,
  ): InventoryEntry => {
    const e: InventoryEntry = {
      ...(keep ? l.keep : undefined),
      id,
      stockItemId: l.itemId,
      godownId,
      qty: Math.max(0, l.qty),
      rate: l.rate,
      perUnitId: l.perUnitId ?? null,
      amount: round2(l.amount),
      inward: roleInward(role, base),
      jobRole: role,
      trackingNo: input.number || undefined,
    };
    if (orderNo) e.orderNo = orderNo;
    else delete e.orderNo;
    if (!e.trackingNo) delete e.trackingNo;
    return e;
  };
  const out: InventoryEntry[] = [];
  for (const l of input.lines) {
    if (!l.itemId || !(l.qty > 0)) continue;
    const role = lineRole(base, kind, l.itemId, order);
    out.push(leg(l, role, l.godownId));
    // OUT: the transfer leg at the job worker's godown.
    if (role === 'issue' && jobGodownId && jobGodownId !== l.godownId)
      out.push(leg(l, 'issue-in', jobGodownId, `${l.id}~jw`, false));
    if (role === 'return' && base === 'Material In' && jobGodownId && jobGodownId !== l.godownId)
      out.push(leg(l, 'return-out', jobGodownId, `${l.id}~jw`, false));
    // IN: finished goods made from the principal's material pass through the principal's godown.
    if (role === 'deliver') out.push(leg(l, 'produce', l.godownId, `${l.id}~jw`, false));
  }
  for (const l of input.consumption) {
    if (!l.itemId || !(l.qty > 0)) continue;
    out.push(leg(l, 'consume', l.godownId ?? jobGodownId));
  }
  return out;
}

/** Legs the user does not type (regenerated on every save). */
export function isGeneratedLeg(e: InventoryEntry): boolean {
  return e.jobRole === 'issue-in' || e.jobRole === 'return-out' || e.jobRole === 'produce';
}

/* ------------------------------------------------------------ order status -- */

export interface JobFinishedLine {
  itemId: string;
  ordered: number;
  /** Received from the job worker (OUT) / delivered to the principal (IN). */
  done: number;
  pending: number;
  rate: number;
  value: number;
  dueOn?: ISODate;
}

export interface JobComponentLine {
  itemId: string;
  /** For the whole order (from its components). */
  required: number;
  /** Sent to the job worker (OUT) / received from the principal (IN). */
  issued: number;
  consumed: number;
  returned: number;
  /** With the job worker (OUT) / the principal's material still with us (IN). */
  balance: number;
  /** Standard consumption (order ratio / BoM) for the finished goods done. */
  standard: number;
  /** Still to send (OUT) / to receive (IN) for the pending finished goods. */
  toIssue: number;
  /** Value consumed (at the legs' rates). */
  consumedValue: number;
}

export interface JobScrapLine {
  itemId: string;
  qty: number;
  value: number;
}

export interface JobOrderStatus {
  orderId: string;
  kind: JobKind;
  number: string;
  date: ISODate;
  partyId: string | null;
  godownId: string | null;
  nature: string;
  finished: JobFinishedLine[];
  components: JobComponentLine[];
  scrap: JobScrapLine[];
  /** Material In / Out vouchers against the order (voucher order). */
  movements: string[];
  /** Nothing pending: all finished goods done and no component balance. */
  closed: boolean;
}

interface Acc {
  done: Map<string, number>;
  issued: Map<string, number>;
  consumed: Map<string, number>;
  consumedValue: Map<string, number>;
  returned: Map<string, number>;
  scrap: Map<string, { qty: number; value: number }>;
  movements: string[];
}

function bump(m: Map<string, number>, k: string, v: number) {
  m.set(k, (m.get(k) ?? 0) + v);
}

function emptyAcc(): Acc {
  return {
    done: new Map(),
    issued: new Map(),
    consumed: new Map(),
    consumedValue: new Map(),
    returned: new Map(),
    scrap: new Map(),
    movements: [],
  };
}

/** Legs of Material In / Out vouchers against each order, up to `date` (one pass, memoised). */
function accumulate(books: Books, date: ISODate): Map<string, Acc> {
  return books.memo(`jw|acc|${date}`, () => {
    const out = new Map<string, Acc>();
    for (const v of books.vouchers) {
      if (v.data.date > date) break;
      const orderId = v.data.jobWork?.orderId;
      if (!orderId) continue;
      const base = books.baseOf(v);
      if (base !== 'Material In' && base !== 'Material Out') continue;
      if (v.data.isCancelled || v.data.isOptional) continue;
      const order = books.voucherById.get(orderId);
      if (!order) continue;
      const kind = orderKindOf(books.baseOf(order));
      if (!kind) continue;
      let acc = out.get(orderId);
      if (!acc) out.set(orderId, (acc = emptyAcc()));
      acc.movements.push(v.id);
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId || !e.jobRole) continue;
        const q = e.qty;
        switch (e.jobRole) {
          case 'issue':
            bump(acc.issued, e.stockItemId, q);
            break;
          case 'receive':
            if (kind === 'out') bump(acc.done, e.stockItemId, q);
            else bump(acc.issued, e.stockItemId, q);
            break;
          case 'deliver':
            bump(acc.done, e.stockItemId, q);
            break;
          case 'consume':
            bump(acc.consumed, e.stockItemId, q);
            bump(acc.consumedValue, e.stockItemId, e.amount || 0);
            break;
          case 'return':
            bump(acc.returned, e.stockItemId, q);
            break;
          case 'scrap': {
            const s = acc.scrap.get(e.stockItemId) ?? { qty: 0, value: 0 };
            s.qty += q;
            s.value += e.amount || 0;
            acc.scrap.set(e.stockItemId, s);
            break;
          }
          default:
            break;
        }
      }
    }
    return out;
  });
}

/** Status of one Job Work Order as at `date`. */
export function orderStatus(books: Books, orderId: string, date: ISODate): JobOrderStatus | null {
  return books.memo(`jw|st|${orderId}|${date}`, () => computeStatus(books, orderId, date));
}

function computeStatus(books: Books, orderId: string, date: ISODate): JobOrderStatus | null {
  const order = books.voucherById.get(orderId);
  if (!order) return null;
  const kind = orderKindOf(books.baseOf(order));
  if (!kind) return null;
  const acc = accumulate(books, date).get(orderId) ?? emptyAcc();
  const q = (itemId: string, n: number) => roundQty(books, itemId, n);

  // Finished goods by item (several lines of one item share what was done, in line order).
  const finished: JobFinishedLine[] = [];
  const fgIndex = new Map<string, JobFinishedLine>();
  for (const e of order.data.inventoryEntries) {
    if (!e.stockItemId) continue;
    const prev = fgIndex.get(e.stockItemId);
    if (prev) {
      prev.ordered += e.qty;
      prev.value += e.amount || 0;
      if (e.dueOn && (!prev.dueOn || e.dueOn < prev.dueOn)) prev.dueOn = e.dueOn;
      continue;
    }
    const line: JobFinishedLine = {
      itemId: e.stockItemId,
      ordered: e.qty,
      done: 0,
      pending: 0,
      rate: e.rate || 0,
      value: e.amount || 0,
      dueOn: e.dueOn,
    };
    fgIndex.set(e.stockItemId, line);
    finished.push(line);
  }
  for (const [itemId, n] of acc.done) {
    let line = fgIndex.get(itemId);
    if (!line) {
      line = { itemId, ordered: 0, done: 0, pending: 0, rate: 0, value: 0 };
      fgIndex.set(itemId, line);
      finished.push(line);
    }
    line.done += n;
  }
  for (const l of finished) {
    l.ordered = q(l.itemId, l.ordered);
    l.done = q(l.itemId, l.done);
    l.pending = q(l.itemId, Math.max(0, l.ordered - l.done));
    l.value = round2(l.value);
  }

  // Components.
  const ratios = orderRatios(order);
  const required = new Map<string, number>();
  for (const c of order.data.jobWork?.components ?? []) {
    if ((c.type && c.type !== 'component') || !c.stockItemId) continue;
    bump(required, c.stockItemId, c.qty);
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  for (const id of required.keys()) add(id);
  for (const id of acc.issued.keys()) add(id);
  for (const id of acc.consumed.keys()) add(id);
  for (const id of acc.returned.keys()) add(id);
  const components: JobComponentLine[] = ids.map((itemId) => {
    let standard = 0;
    let neededForPending = 0;
    for (const r of ratios) {
      if (r.componentId !== itemId) continue;
      const fg = fgIndex.get(r.finishedId);
      standard += r.perUnit * (fg?.done ?? 0);
      neededForPending += r.perUnit * (fg?.pending ?? 0);
    }
    const issued = acc.issued.get(itemId) ?? 0;
    const consumed = acc.consumed.get(itemId) ?? 0;
    const returned = acc.returned.get(itemId) ?? 0;
    const balance = issued - consumed - returned;
    return {
      itemId,
      required: q(itemId, required.get(itemId) ?? 0),
      issued: q(itemId, issued),
      consumed: q(itemId, consumed),
      returned: q(itemId, returned),
      balance: q(itemId, balance),
      standard: q(itemId, standard),
      toIssue: q(itemId, Math.max(0, neededForPending - Math.max(0, balance))),
      consumedValue: round2(acc.consumedValue.get(itemId) ?? 0),
    };
  });
  const scrap: JobScrapLine[] = [...acc.scrap.entries()].map(([itemId, s]) => ({
    itemId,
    qty: q(itemId, s.qty),
    value: round2(s.value),
  }));
  const closed = finished.every((l) => l.pending <= 0) && components.every((c) => Math.abs(c.balance) < 1e-9);
  return {
    orderId,
    kind,
    number: order.data.number,
    date: order.data.date,
    partyId: order.data.partyLedgerId ?? null,
    godownId: order.data.jobWork?.godownId ?? null,
    nature: order.data.jobWork?.nature ?? '',
    finished,
    components,
    scrap,
    movements: acc.movements,
    closed,
  };
}

/** Job Work Orders of a kind (voucher order), optionally of one party. */
export function jobOrders(books: Books, kind: JobKind | null, partyId?: string | null): R<'voucher'>[] {
  const list = books.memo(`jw|orders`, () =>
    books.vouchers.filter((v) => !v.data.isCancelled && orderKindOf(books.baseOf(v)) !== null),
  );
  return list.filter(
    (v) =>
      (!kind || orderKindOf(books.baseOf(v)) === kind) &&
      (partyId === undefined || partyId === null || v.data.partyLedgerId === partyId),
  );
}

/** Orders that still have something pending as at `date` (the "Order No." list of Material In / Out). */
export function pendingJobOrders(
  books: Books,
  date: ISODate,
  partyId?: string | null,
  keepId?: string | null,
): JobOrderStatus[] {
  const out: JobOrderStatus[] = [];
  for (const o of jobOrders(books, null, partyId)) {
    if (o.data.date > date && o.id !== keepId) continue;
    const st = orderStatus(books, o.id, date);
    if (st && (!st.closed || o.id === keepId)) out.push(st);
  }
  return out;
}

/** Outstanding status of every order as at `date` (Job Work Outstandings). */
export function jobOutstandings(books: Books, kind: JobKind, date: ISODate, all = false): JobOrderStatus[] {
  const out: JobOrderStatus[] = [];
  for (const o of jobOrders(books, kind)) {
    if (o.data.date > date) continue;
    const st = orderStatus(books, o.id, date);
    if (st && (all || !st.closed)) out.push(st);
  }
  return out;
}

/* ------------------------------------------------------------ voucher fill -- */

export interface FillLine {
  itemId: string;
  godownId: string | null;
  qty: number;
  rate: number;
  amount: number;
}

/**
 * Lines a Material In / Out voucher starts with when an order is picked (what is pending):
 *   Material Out, OUT order → components still to send (from `ourGodownId`)
 *   Material In,  OUT order → finished goods still to receive (into `ourGodownId`)
 *   Material In,  IN order  → the principal's components still to receive (into the order's godown)
 *   Material Out, IN order  → finished goods still to deliver (from the order's godown)
 */
export function pendingLines(
  books: Books,
  base: 'Material Out' | 'Material In',
  orderId: string,
  date: ISODate,
  ourGodownId: string | null,
): FillLine[] {
  const st = orderStatus(books, orderId, date);
  if (!st) return [];
  const godown = st.kind === 'out' ? ourGodownId : (st.godownId ?? ourGodownId);
  const sendsComponents =
    (base === 'Material Out' && st.kind === 'out') || (base === 'Material In' && st.kind === 'in');
  const out: FillLine[] = [];
  if (sendsComponents) {
    for (const c of st.components) {
      if (!(c.toIssue > 0)) continue;
      const rate = st.kind === 'out' ? costRateOf(books, c.itemId, date) : 0;
      out.push({
        itemId: c.itemId,
        godownId: godown,
        qty: c.toIssue,
        rate,
        amount: round2(c.toIssue * rate),
      });
    }
  } else {
    for (const f of st.finished) {
      if (!(f.pending > 0)) continue;
      out.push({ itemId: f.itemId, godownId: godown, qty: f.pending, rate: 0, amount: 0 });
    }
  }
  return out;
}

/**
 * Consumption lines for the finished goods of a Material In (OUT order: consumed at the job
 * worker's godown) or Material Out (IN order: the principal's material), valued at cost.
 * Also returns the material cost per finished line (for its rate).
 */
export function consumptionLines(
  books: Books,
  order: R<'voucher'> | null | undefined,
  finished: { itemId: string; qty: number }[],
  date: ISODate,
  godownId: string | null,
): { lines: FillLine[]; cost: number[] } {
  const total = new Map<string, number>();
  const per: Map<string, number>[] = finished.map((f) => {
    const m = consumptionFor(books, order, f.itemId, f.qty);
    for (const [k, v] of m) total.set(k, (total.get(k) ?? 0) + v);
    return m;
  });
  const rates = new Map<string, number>();
  const lines: FillLine[] = [];
  for (const [itemId, qty] of total) {
    const rate = costRateOf(books, itemId, date, godownId);
    rates.set(itemId, rate);
    const q = roundQty(books, itemId, qty);
    lines.push({ itemId, godownId, qty: q, rate, amount: round2(q * rate) });
  }
  const cost = per.map((m) => {
    let c = 0;
    for (const [k, v] of m) c += v * (rates.get(k) ?? 0);
    return round2(c);
  });
  return { lines, cost };
}

/* ------------------------------------------------------------ stock with -- */

export interface ThirdPartyStock {
  godownId: string;
  godown: string;
  partyIds: string[];
  items: { itemId: string; qty: number; rate: number; value: number }[];
  value: number;
}

/**
 * Stock with Job Workers (kind 'out': godowns "Our stock with third party" and the job
 * worker godowns of OUT orders; valued at the item's average cost — it is our stock) or
 * Stock of Principals (kind 'in': godowns "Third party stock with us"; valued at the rate
 * it came in — not our stock).
 */
export function stockWithThirdParty(books: Books, kind: JobKind, date: ISODate): ThirdPartyStock[] {
  return books.memo(`jw|tps|${kind}|${date}`, () => {
    const godowns = new Map<string, Set<string>>();
    for (const g of books.godowns.values()) {
      const flag = kind === 'out' ? g.data.thirdParty && !g.data.thirdPartyWithUs : g.data.thirdPartyWithUs;
      if (flag) godowns.set(g.id, new Set());
    }
    for (const o of jobOrders(books, kind)) {
      const gid = o.data.jobWork?.godownId;
      if (!gid || !books.godowns.has(gid)) continue;
      const parties = godowns.get(gid) ?? new Set<string>();
      if (o.data.partyLedgerId) parties.add(o.data.partyLedgerId);
      godowns.set(gid, parties);
    }
    const out: ThirdPartyStock[] = [];
    for (const [gid, parties] of godowns) {
      const items: ThirdPartyStock['items'] = [];
      let value = 0;
      for (const itemId of books.stockItems.keys()) {
        const b = books.stockBalance(itemId, date, gid);
        if (Math.abs(b.qty) < 1e-9) continue;
        // Ours at the item's average cost; the principal's at the rate it came in (often nil).
        const rate =
          kind === 'out'
            ? books.stockBalance(itemId, date).rate || b.rate
            : b.inQty > 0
              ? b.inValue / b.inQty
              : 0;
        const v = round2(b.qty * rate);
        value += v;
        items.push({ itemId, qty: b.qty, rate: roundTo(rate, 2), value: v });
      }
      items.sort((a, b) =>
        (books.stockItems.get(a.itemId)?.data.name ?? '').localeCompare(
          books.stockItems.get(b.itemId)?.data.name ?? '',
        ),
      );
      out.push({
        godownId: gid,
        godown: books.godowns.get(gid)?.data.name ?? '',
        partyIds: [...parties],
        items,
        value: round2(value),
      });
    }
    return out.sort((a, b) => a.godown.localeCompare(b.godown));
  });
}

/* ------------------------------------------------------------ registers -- */

export interface MovementLine {
  voucherId: string;
  date: ISODate;
  number: string;
  partyId: string | null;
  orderNo: string;
  itemId: string;
  role: JobWorkRole | null;
  godownId: string | null;
  qty: number;
  rate: number;
  value: number;
}

/** Lines of Material Out or Material In vouchers in a period (the legs a user typed, not generated ones). */
export function materialMovements(
  books: Books,
  base: 'Material Out' | 'Material In',
  from: ISODate,
  to: ISODate,
): MovementLine[] {
  const out: MovementLine[] = [];
  for (const v of books.vouchers) {
    if (v.data.date < from) continue;
    if (v.data.date > to) break;
    if (books.baseOf(v) !== base || v.data.isCancelled) continue;
    const order = v.data.jobWork?.orderId ? books.voucherById.get(v.data.jobWork.orderId) : undefined;
    for (const e of v.data.inventoryEntries) {
      if (!e.stockItemId || isGeneratedLeg(e)) continue;
      out.push({
        voucherId: v.id,
        date: v.data.date,
        number: v.data.number,
        partyId: v.data.partyLedgerId ?? null,
        orderNo: order?.data.number ?? e.orderNo ?? v.data.dispatch?.orderNos ?? '',
        itemId: e.stockItemId,
        role: e.jobRole ?? null,
        godownId: e.godownId,
        qty: e.qty,
        rate: e.rate,
        value: round2(e.amount || 0),
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------ analysis -- */

export interface AnalysisLine {
  orderId: string;
  itemId: string;
  /** Finished goods done (for the standard). */
  finishedDone: number;
  standard: number;
  actual: number;
  /** actual − standard (+ excess consumption, − saving). */
  variance: number;
  variancePct: number;
  consumedValue: number;
}

/** Consumption vs order / BoM standard per order and component, plus scrap (Job Work Analysis). */
export function jobWorkAnalysis(
  books: Books,
  kind: JobKind,
  date: ISODate,
): { orderId: string; lines: AnalysisLine[]; scrap: JobScrapLine[]; finishedDone: number }[] {
  const out: { orderId: string; lines: AnalysisLine[]; scrap: JobScrapLine[]; finishedDone: number }[] = [];
  for (const o of jobOrders(books, kind)) {
    if (o.data.date > date) continue;
    const st = orderStatus(books, o.id, date);
    if (!st || !st.movements.length) continue;
    const finishedDone = st.finished.reduce((s, f) => s + f.done, 0);
    const lines = st.components
      .filter((c) => c.standard > 0 || c.consumed > 0)
      .map((c) => {
        const variance = roundQty(books, c.itemId, c.consumed - c.standard);
        return {
          orderId: o.id,
          itemId: c.itemId,
          finishedDone,
          standard: c.standard,
          actual: c.consumed,
          variance,
          variancePct: c.standard > 0 ? round2((variance / c.standard) * 100) : 0,
          consumedValue: c.consumedValue,
        };
      });
    out.push({ orderId: o.id, lines, scrap: st.scrap, finishedDone });
  }
  return out;
}

/* ------------------------------------------------------------ ITC-04 -- */

export type Itc04Frequency = 'quarterly' | 'half-yearly';

/** The ITC-04 return period (quarter or half-year of the financial year) containing `date`. */
export function itc04Period(
  date: ISODate,
  freq: Itc04Frequency,
): { from: ISODate; to: ISODate; code: string } {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const fy = m >= 4 ? y : y - 1;
  if (freq === 'half-yearly') {
    const first = m >= 4 && m <= 9;
    return first
      ? { from: `${fy}-04-01`, to: `${fy}-09-30`, code: `17${fy + 1}` }
      : { from: `${fy}-10-01`, to: `${fy + 1}-03-31`, code: `18${fy + 1}` };
  }
  const q = m >= 4 ? Math.floor((m - 4) / 3) : 3;
  const startMonth = [4, 7, 10, 1][q]!;
  const startYear = q === 3 ? fy + 1 : fy;
  const from = `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
  const endMonth = startMonth + 2;
  const to = addDays(
    endMonth === 12 ? `${startYear + 1}-01-01` : `${startYear}-${String(endMonth + 1).padStart(2, '0')}-01`,
    -1,
  );
  return { from, to, code: `${13 + q}${fy + 1}` };
}

export interface Itc04Sent {
  voucherId: string;
  gstin: string;
  state: string;
  partyId: string | null;
  challanNo: string;
  challanDate: ISODate;
  goodsType: 'Inputs' | 'Capital Goods';
  itemId: string;
  description: string;
  hsn: string;
  uqc: string;
  qty: number;
  taxable: number;
  igstRate: number;
  cgstRate: number;
  sgstRate: number;
  cessRate: number;
}

export interface Itc04Received {
  voucherId: string;
  gstin: string;
  state: string;
  partyId: string | null;
  originalChallanNo: string;
  originalChallanDate: ISODate | '';
  challanNo: string;
  challanDate: ISODate;
  nature: string;
  itemId: string;
  description: string;
  uqc: string;
  qty: number;
  lossUqc: string;
  lossQty: number;
}

function uqcOf(books: Books, itemId: string): string {
  const unit = books.units.get(books.stockItems.get(itemId)?.data.unitId ?? '');
  return unit?.data.uqc || (unit ? unit.data.symbol.toUpperCase() : 'OTH-OTHERS');
}

function partyGst(books: Books, partyId: string | null | undefined): { gstin: string; state: string } {
  const l = partyId ? books.ledgers.get(partyId)?.data : undefined;
  const gstin = l?.gstin ?? '';
  return { gstin, state: l?.state || stateFromGstin(gstin) || '' };
}

/**
 * ITC-04 (goods sent to / received back from job workers, Rule 45(3) CGST Rules):
 *   Table 4  — Material Out of OUT orders (challans of inputs sent)
 *   Table 5A — Material In of OUT orders (goods received back; losses & wastes = scrap)
 */
export function itc04(
  books: Books,
  from: ISODate,
  to: ISODate,
): { sent: Itc04Sent[]; received: Itc04Received[] } {
  return books.memo(`jw|itc04|${from}|${to}`, () => {
    const sent: Itc04Sent[] = [];
    const received: Itc04Received[] = [];
    const firstOut = new Map<string, R<'voucher'>>();
    for (const v of books.vouchers) {
      if (v.data.date > to) break;
      const base = books.baseOf(v);
      if (base !== 'Material Out' && base !== 'Material In') continue;
      if (v.data.isCancelled || v.data.isOptional) continue;
      const orderId = v.data.jobWork?.orderId ?? null;
      const order = orderId ? books.voucherById.get(orderId) : undefined;
      const kind = order ? orderKindOf(books.baseOf(order)) : null;
      // Only goods sent BY us (OUT orders, or a Material Out to a job worker's godown).
      const toJobWorker =
        kind === 'out' || (!order && v.data.inventoryEntries.some((e) => e.jobRole === 'issue-in'));
      if (!toJobWorker) continue;
      if (base === 'Material Out' && orderId && !firstOut.has(orderId)) firstOut.set(orderId, v);
      if (v.data.date < from) continue;
      const { gstin, state } = partyGst(books, v.data.partyLedgerId);
      const intra = isIntraState(books, state || undefined);
      if (base === 'Material Out') {
        for (const e of v.data.inventoryEntries) {
          if (e.jobRole !== 'issue' || !e.stockItemId) continue;
          const rate = gstRateOf(books, { stockItemId: e.stockItemId, amount: e.amount });
          sent.push({
            voucherId: v.id,
            gstin,
            state,
            partyId: v.data.partyLedgerId ?? null,
            challanNo: v.data.number,
            challanDate: v.data.date,
            goodsType: 'Inputs',
            itemId: e.stockItemId,
            description: books.stockItems.get(e.stockItemId)?.data.name ?? '',
            hsn: hsnOf(books, { stockItemId: e.stockItemId, amount: e.amount }),
            uqc: uqcOf(books, e.stockItemId),
            qty: e.qty,
            taxable: round2(e.amount || 0),
            igstRate: intra ? 0 : rate,
            cgstRate: intra ? rate / 2 : 0,
            sgstRate: intra ? rate / 2 : 0,
            cessRate: 0,
          });
        }
      } else {
        const orig = orderId ? firstOut.get(orderId) : undefined;
        const scrap = v.data.inventoryEntries.filter((e) => e.jobRole === 'scrap' && e.stockItemId);
        let lossGiven = false;
        for (const e of v.data.inventoryEntries) {
          if ((e.jobRole !== 'receive' && e.jobRole !== 'return') || !e.stockItemId) continue;
          const loss: InventoryEntry[] = !lossGiven && scrap.length ? scrap : [];
          lossGiven = lossGiven || loss.length > 0;
          received.push({
            voucherId: v.id,
            gstin,
            state,
            partyId: v.data.partyLedgerId ?? null,
            originalChallanNo: orig?.data.number ?? '',
            originalChallanDate: orig?.data.date ?? '',
            challanNo: v.data.reference || v.data.number,
            challanDate: v.data.date,
            nature: v.data.jobWork?.nature || order?.data.jobWork?.nature || '',
            itemId: e.stockItemId,
            description: books.stockItems.get(e.stockItemId)?.data.name ?? '',
            uqc: uqcOf(books, e.stockItemId),
            qty: e.qty,
            lossUqc: loss.length ? uqcOf(books, loss[0]!.stockItemId) : '',
            lossQty: loss.reduce((s, x) => s + x.qty, 0),
          });
        }
      }
    }
    return { sent, received };
  });
}

/** dd-mm-yyyy (GST portal date format). */
function portalDate(d: ISODate | ''): string {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${day}-${m}-${y}`;
}

function stateCode(state: string, gstin: string): string {
  if (gstin.length >= 2) return gstin.slice(0, 2);
  const hit = Object.entries(GST_STATE_CODES).find(([, n]) => n.toLowerCase() === state.toLowerCase());
  return hit?.[0] ?? '';
}

/** ITC-04 JSON in the GST offline tool's shape (m2jw = Table 4, jw2m = Table 5A). */
export function itc04Json(
  books: Books,
  data: { sent: Itc04Sent[]; received: Itc04Received[] },
  fp: string,
): Record<string, unknown> {
  const group = <T extends { gstin: string; state: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const k = `${r.gstin}|${r.state}`;
      const list = m.get(k);
      if (list) list.push(r);
      else m.set(k, [r]);
    }
    return [...m.values()];
  };
  return {
    gstin: books.data.gstin,
    fp,
    m2jw: group(data.sent).map((rows) => ({
      jw_gstin: rows[0]!.gstin || undefined,
      jw_stcd: stateCode(rows[0]!.state, rows[0]!.gstin),
      itms: rows.map((r) => ({
        chnum: r.challanNo,
        chdt: portalDate(r.challanDate),
        goods_ty: r.goodsType === 'Inputs' ? '7b' : '7a',
        desc: r.description,
        hsn: r.hsn || undefined,
        uqc: r.uqc,
        qty: r.qty,
        txval: r.taxable,
        tx_i: r.igstRate,
        tx_c: r.cgstRate,
        tx_s: r.sgstRate,
        tx_cs: r.cessRate,
      })),
    })),
    jw2m: group(data.received).map((rows) => ({
      jw_gstin: rows[0]!.gstin || undefined,
      jw_stcd: stateCode(rows[0]!.state, rows[0]!.gstin),
      itms: rows.map((r) => ({
        o_chnum: r.originalChallanNo,
        o_chdt: portalDate(r.originalChallanDate),
        jw2_chnum: r.challanNo,
        jw2_chdt: portalDate(r.challanDate),
        nat_jw: r.nature,
        desc: r.description,
        uqc: r.uqc,
        qty: r.qty,
        lwuqc: r.lossUqc || undefined,
        lwqty: r.lossQty || undefined,
      })),
    })),
  };
}
