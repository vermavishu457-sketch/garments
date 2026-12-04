/**
 * Job work vouchers — the pure part of the entry screen (no React): draft ⇄ voucher,
 * the BoM / consumption auto-fill and validation. JobWorkVoucher.tsx and the unit tests
 * (tests/unit/tally-job-work.test.ts) use it.
 *
 *   Job Work Out / In Order   first grid = finished goods (with Due on), second grid =
 *                             components (filled from each finished item's BoM)
 *   Material Out / In         first grid = what moves (godown = our / the principal's);
 *                             second grid = components consumed (filled from the order)
 */
import type { Books } from '@/lib/tally/engine/books';
import {
  componentsFromBom,
  consumptionLines,
  costRateOf,
  isGeneratedLeg,
  jobLegs,
  lineRole,
  orderKindOf,
  pendingLines,
  roundQty,
  type JobKind,
} from '@/lib/tally/engine/job-work';
import { round2, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type {
  InventoryEntry,
  ISODate,
  JobWorkComponent,
  TallyRecord,
  Voucher,
  VoucherBase,
} from '@/lib/tally/types';
import {
  emptyLine,
  filledLines,
  lineAmount,
  withTrailing,
  type Draft,
  type DraftLine,
  type Section,
} from '../vouchers/inventory/model';

export type JobBase = 'Job Work Out Order' | 'Job Work In Order' | 'Material Out' | 'Material In';

export interface JobDraft extends Draft {
  /** Material In / Out: the order it is against. */
  orderId: string | null;
  /** Job worker's godown (OUT) / principal's godown (IN). */
  jobGodownId: string | null;
  /** Nature of processing (ITC-04). */
  nature: string;
  /** Second-grid line key → first-grid line key it belongs to (order components). */
  link: Record<string, string>;
  /** Second-grid lines filled automatically (regenerated when the first grid changes). */
  auto: Record<string, true>;
}

export function isOrderBase(base: VoucherBase): base is 'Job Work Out Order' | 'Job Work In Order' {
  return base === 'Job Work Out Order' || base === 'Job Work In Order';
}

export function emptyJobDraft(number: string, date: ISODate): JobDraft {
  return {
    number,
    date,
    partyLedgerId: null,
    reference: '',
    orderNos: '',
    narration: '',
    isOptional: false,
    source: [emptyLine()],
    dest: [emptyLine()],
    orderId: null,
    jobGodownId: null,
    nature: '',
    link: {},
    auto: {},
  };
}

/** Kind of the job work the draft is about (the order base, or the picked order's). */
export function draftKind(books: Books, base: VoucherBase, draft: Pick<JobDraft, 'orderId'>): JobKind | null {
  const own = orderKindOf(base);
  if (own) return own;
  const order = draft.orderId ? books.voucherById.get(draft.orderId) : undefined;
  return order ? orderKindOf(books.baseOf(order)) : null;
}

/** Does this voucher use the second grid (components / consumption)? */
export function hasSecondGrid(base: VoucherBase, kind: JobKind | null): boolean {
  if (isOrderBase(base)) return true;
  if (base === 'Material In') return kind === 'out';
  return kind === 'in';
}

const lineOf = (
  books: Books,
  itemId: string,
  godownId: string | null,
  qty: number,
  rate: number,
  key = newId(),
): DraftLine => {
  const item = books.stockItems.get(itemId)?.data;
  const perUnitId = item?.unitId ?? null;
  return {
    key,
    itemId,
    godownId,
    qty,
    rate,
    perUnitId,
    amount: lineAmount(item, qty, rate, perUnitId),
    dueOn: null,
  };
};

/* --------------------------------------------------------------- auto fill */

/**
 * Orders: components of every finished line with a BoM (component qty × ordered qty ÷ unit of
 * manufacture). Automatic lines are replaced (keys reused per finished line + item, so rows
 * don't remount); lines the user typed are kept.
 */
export function regenComponents(books: Books, draft: JobDraft): JobDraft {
  const reuse = new Map<string, DraftLine>();
  const manual: DraftLine[] = [];
  for (const l of draft.dest) {
    if (!l.itemId) continue;
    if (draft.auto[l.key]) reuse.set(`${draft.link[l.key]}|${l.itemId}`, l);
    else manual.push(l);
  }
  const link: Record<string, string> = {};
  const auto: Record<string, true> = {};
  for (const l of manual) if (draft.link[l.key]) link[l.key] = draft.link[l.key]!;
  const generated: DraftLine[] = [];
  for (const fg of filledLines(draft.source)) {
    const comps = componentsFromBom(books, fg.key, fg.itemId!, fg.qty ?? 0);
    if (!comps) continue;
    for (const c of comps) {
      const old = reuse.get(`${fg.key}|${c.stockItemId}`);
      const rate = old?.rate ?? costRateOf(books, c.stockItemId, draft.date);
      const line = lineOf(books, c.stockItemId, null, c.qty, rate ?? 0, old?.key);
      generated.push(line);
      link[line.key] = fg.key;
      auto[line.key] = true;
    }
  }
  return { ...draft, dest: withTrailing([...generated, ...manual]), link, auto };
}

/**
 * Material In (OUT order) / Material Out (IN order): components consumed for the finished goods
 * of the first grid (order ratios, else BoM) at the job worker's / principal's godown. Automatic
 * lines are replaced, typed ones kept. Material In finished lines are valued at the cost of the
 * material consumed for them.
 */
export function regenConsumption(books: Books, base: VoucherBase, draft: JobDraft): JobDraft {
  const kind = draftKind(books, base, draft);
  if (!hasSecondGrid(base, kind) || isOrderBase(base)) return draft;
  const order = draft.orderId ? books.voucherById.get(draft.orderId) : undefined;
  const finishedRole = base === 'Material In' ? 'receive' : 'deliver';
  const fgLines = filledLines(draft.source).filter(
    (l) => lineRole(base as 'Material In' | 'Material Out', kind, l.itemId!, order) === finishedRole,
  );
  const { lines, cost } = consumptionLines(
    books,
    order,
    fgLines.map((l) => ({ itemId: l.itemId!, qty: l.qty ?? 0 })),
    draft.date,
    draft.jobGodownId,
  );
  const reuse = new Map<string, DraftLine>();
  const manual: DraftLine[] = [];
  for (const l of draft.dest) {
    if (!l.itemId) continue;
    if (draft.auto[l.key]) reuse.set(l.itemId, l);
    else manual.push(l);
  }
  const auto: Record<string, true> = {};
  const generated = lines.map((c) => {
    const old = reuse.get(c.itemId);
    const line = lineOf(books, c.itemId, c.godownId, c.qty, c.rate, old?.key);
    auto[line.key] = true;
    return line;
  });
  let source = draft.source;
  if (base === 'Material In') {
    const costOf = new Map(fgLines.map((l, i) => [l.key, cost[i] ?? 0]));
    source = draft.source.map((l) => {
      const c = costOf.get(l.key);
      if (c === undefined || !l.qty) return l;
      const rate = roundTo(c / l.qty, 2);
      return { ...l, rate, amount: round2(c) };
    });
  }
  return { ...draft, source, dest: withTrailing([...generated, ...manual]), auto };
}

/**
 * Picking an order in a Material In / Out: party and godown come from the order and the first
 * grid starts with what is pending (components to send, finished goods to receive …).
 */
export function applyOrder(
  books: Books,
  base: 'Material Out' | 'Material In',
  draft: JobDraft,
  orderId: string | null,
  ourGodownId: string | null,
): JobDraft {
  if (!orderId) return { ...draft, orderId: null };
  const order = books.voucherById.get(orderId);
  if (!order) return draft;
  const fill = pendingLines(books, base, orderId, draft.date, ourGodownId);
  const next: JobDraft = {
    ...draft,
    orderId,
    partyLedgerId: draft.partyLedgerId ?? order.data.partyLedgerId ?? null,
    jobGodownId: order.data.jobWork?.godownId ?? draft.jobGodownId,
    nature: draft.nature || order.data.jobWork?.nature || '',
    source: withTrailing(fill.map((f) => lineOf(books, f.itemId, f.godownId, f.qty, f.rate))),
    dest: [emptyLine()],
    auto: {},
    link: {},
  };
  return regenConsumption(books, base, next);
}

/* --------------------------------------------------------------- conversion */

const toLine = (e: InventoryEntry, fresh: boolean): DraftLine => {
  const keep: Partial<InventoryEntry> = { ...e };
  for (const f of [
    'id',
    'stockItemId',
    'godownId',
    'qty',
    'rate',
    'perUnitId',
    'amount',
    'dueOn',
    'inward',
    'jobRole',
    'trackingNo',
    'orderNo',
  ] as const)
    delete keep[f];
  return {
    key: fresh ? newId() : e.id,
    itemId: e.stockItemId || null,
    godownId: e.godownId ?? null,
    qty: e.qty,
    rate: e.rate,
    perUnitId: e.perUnitId ?? null,
    amount: e.amount,
    dueOn: e.dueOn ?? null,
    keep,
  };
};

/** Editable draft of a saved job work voucher (`duplicate`: every line gets a new id — Alt+2). */
export function jobDraftFromVoucher(
  base: VoucherBase,
  v: Voucher,
  opts: { duplicate?: boolean } = {},
): JobDraft {
  const fresh = Boolean(opts.duplicate);
  const d = emptyJobDraft(v.number, v.date);
  const jw = v.jobWork ?? {};
  const common = {
    ...d,
    partyLedgerId: v.partyLedgerId ?? null,
    reference: v.reference ?? '',
    narration: v.narration ?? '',
    isOptional: Boolean(v.isOptional),
    jobGodownId: jw.godownId ?? null,
    nature: jw.nature ?? '',
    orderId: jw.orderId ?? null,
  };
  if (isOrderBase(base)) {
    const keyMap = new Map<string, string>();
    const source = v.inventoryEntries.map((e) => {
      const l = toLine(e, fresh);
      keyMap.set(e.id, l.key);
      return l;
    });
    const link: Record<string, string> = {};
    const dest = (jw.components ?? []).map((c) => {
      const key = fresh ? newId() : c.id;
      link[key] = keyMap.get(c.entryId) ?? c.entryId;
      const rate = c.rate ?? 0;
      return {
        key,
        itemId: c.stockItemId,
        godownId: null,
        qty: c.qty,
        rate,
        perUnitId: null,
        amount: round2(c.qty * rate),
        dueOn: null,
      } satisfies DraftLine;
    });
    return { ...common, source: withTrailing(source), dest: withTrailing(dest), link };
  }
  const source: DraftLine[] = [];
  const dest: DraftLine[] = [];
  for (const e of v.inventoryEntries) {
    if (isGeneratedLeg(e)) continue;
    if (e.jobRole === 'consume') dest.push(toLine(e, fresh));
    else source.push(toLine(e, fresh));
  }
  return { ...common, source: withTrailing(source), dest: withTrailing(dest) };
}

export interface JobBuildContext {
  voucherTypeId: string;
  base: VoucherBase;
  /** Godown used when a line has none (Main Location). */
  defaultGodownId: string | null;
  existing?: Voucher;
  now?: string;
}

const inputLine = (l: DraftLine, books: Books, fallbackGodown: string | null) => {
  const item = books.stockItems.get(l.itemId!)?.data;
  const qty = Math.max(0, l.qty ?? 0);
  const rate = l.rate ?? 0;
  return {
    id: l.key,
    itemId: l.itemId!,
    godownId: l.godownId ?? fallbackGodown,
    qty,
    rate,
    amount: round2(l.amount ?? lineAmount(item, qty, rate, l.perUnitId)),
    perUnitId: l.perUnitId ?? item?.unitId ?? null,
    keep: l.keep,
  };
};

/** The voucher a draft saves as. */
export function buildJobVoucher(books: Books, draft: JobDraft, ctx: JobBuildContext): Voucher {
  const base = ctx.base;
  const now = ctx.now ?? new Date().toISOString();
  const prev = ctx.existing;
  const number = draft.number.trim();
  let inventoryEntries: InventoryEntry[];
  const jobWork: NonNullable<Voucher['jobWork']> = {
    godownId: draft.jobGodownId || null,
    nature: draft.nature.trim() || undefined,
  };
  if (isOrderBase(base)) {
    const inward = base === 'Job Work Out Order';
    const fg = filledLines(draft.source);
    inventoryEntries = fg.map((l) => {
      const x = inputLine(l, books, null);
      const e: InventoryEntry = {
        ...l.keep,
        id: x.id,
        stockItemId: x.itemId,
        godownId: l.godownId ?? null,
        qty: x.qty,
        rate: x.rate,
        perUnitId: x.perUnitId,
        amount: x.amount,
        inward,
        dueOn: l.dueOn ?? draft.date,
        orderNo: number || undefined,
      };
      if (!e.orderNo) delete e.orderNo;
      return e;
    });
    const fgKeys = new Set(fg.map((l) => l.key));
    const first = fg[0]?.key ?? '';
    jobWork.components = filledLines(draft.dest).map((l): JobWorkComponent => ({
      id: l.key,
      entryId: fgKeys.has(draft.link[l.key] ?? '') ? draft.link[l.key]! : first,
      stockItemId: l.itemId!,
      qty: Math.max(0, l.qty ?? 0),
      rate: l.rate ?? 0,
      type: 'component',
    }));
  } else {
    const kind = draftKind(books, base, draft);
    const order = draft.orderId ? (books.voucherById.get(draft.orderId) ?? null) : null;
    jobWork.orderId = draft.orderId;
    inventoryEntries = jobLegs({
      base: base as 'Material Out' | 'Material In',
      kind,
      order,
      jobGodownId: draft.jobGodownId,
      number,
      lines: filledLines(draft.source).map((l) => inputLine(l, books, ctx.defaultGodownId)),
      consumption: hasSecondGrid(base, kind)
        ? filledLines(draft.dest).map((l) => inputLine(l, books, draft.jobGodownId ?? ctx.defaultGodownId))
        : [],
    });
  }
  const voucher: Voucher = {
    ...prev,
    voucherTypeId: ctx.voucherTypeId,
    number,
    date: draft.date,
    reference: draft.reference.trim() || undefined,
    narration: draft.narration.trim() || undefined,
    partyLedgerId: draft.partyLedgerId,
    mode: 'inventory',
    ledgerEntries: prev?.ledgerEntries ?? [],
    inventoryEntries,
    isOptional: draft.isOptional || undefined,
    createdAt: prev?.createdAt ?? now,
    jobWork,
  };
  if (prev) voucher.alteredAt = now;
  if (!isOrderBase(base)) {
    const order = draft.orderId ? books.voucherById.get(draft.orderId) : undefined;
    voucher.dispatch = { ...prev?.dispatch, orderNos: order?.data.number || undefined };
  }
  return voucher;
}

/* --------------------------------------------------------------- validation */

export interface JobProblem {
  message: string;
  section?: Section;
  index?: number;
}

/** First problem that blocks saving, or null. */
export function validateJobDraft(
  books: Books,
  base: VoucherBase,
  draft: JobDraft,
  opts: { numberRequired?: boolean } = {},
): JobProblem | null {
  if (opts.numberRequired && !draft.number.trim()) return { message: 'Voucher number cannot be empty.' };
  if (draft.date < books.booksFrom) return { message: 'Voucher date is before the books beginning date.' };
  if (!draft.partyLedgerId) return { message: 'Party A/c name cannot be empty.' };
  const kind = draftKind(books, base, draft);
  if (!isOrderBase(base) && draft.orderId && !books.voucherById.has(draft.orderId))
    return { message: 'The job work order no longer exists.' };
  if (base === 'Material In' && kind === 'out' && !draft.jobGodownId)
    return { message: "Job worker's godown cannot be empty." };
  if (kind === 'in' && !draft.jobGodownId) return { message: "Principal's godown cannot be empty." };
  const sections: Section[] = hasSecondGrid(base, kind) ? ['source', 'dest'] : ['source'];
  let count = 0;
  for (const section of sections) {
    const lines = draft[section];
    for (let index = 0; index < lines.length; index++) {
      const l = lines[index]!;
      if (!l.itemId) continue;
      if (section === 'source') count++;
      const item = books.stockItems.get(l.itemId);
      if (!item) return { message: 'Stock item not found.', section, index };
      const name = item.data.name;
      if (!l.qty || l.qty <= 0) return { message: `Quantity of ${name} cannot be zero.`, section, index };
      if ((l.rate ?? 0) < 0 || (l.amount ?? 0) < 0)
        return { message: `Rate/amount of ${name} cannot be negative.`, section, index };
    }
  }
  if (count === 0) return { message: 'Enter at least one stock item.' };
  return null;
}

export interface JobNegative {
  itemId: string;
  godownId: string | null;
  qty: number;
}

/** Outward legs that take an item below zero in a godown (the voucher's own old effect taken out). */
export function jobNegativeStock(
  books: Books,
  voucher: Voucher,
  original?: TallyRecord<'voucher'> | null,
): JobNegative[] {
  if (voucher.isOptional) return [];
  const net = new Map<string, number>();
  const outKeys: string[] = [];
  for (const e of voucher.inventoryEntries) {
    if (!e.stockItemId) continue;
    const k = `${e.stockItemId}|${e.godownId ?? ''}`;
    net.set(k, (net.get(k) ?? 0) + (e.inward ? e.qty : -e.qty));
    if (!e.inward && !outKeys.includes(k)) outKeys.push(k);
  }
  const before = new Map<string, number>();
  if (original && books.movesStock(original) && original.data.date <= voucher.date) {
    for (const e of original.data.inventoryEntries) {
      if (!e.stockItemId) continue;
      const k = `${e.stockItemId}|${e.godownId ?? ''}`;
      before.set(k, (before.get(k) ?? 0) + (e.inward ? e.qty : -e.qty));
    }
  }
  const out: JobNegative[] = [];
  for (const k of outKeys) {
    const n = net.get(k) ?? 0;
    if (n >= 0) continue;
    const [itemId, g] = k.split('|') as [string, string];
    const godownId = g || null;
    const bal = books.stockBalance(itemId, voucher.date, godownId).qty;
    const after = roundQty(books, itemId, bal - (before.get(k) ?? 0) + n);
    if (after < 0) out.push({ itemId, godownId, qty: after });
  }
  return out;
}
