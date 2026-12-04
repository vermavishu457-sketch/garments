'use client';

/**
 * Job work voucher entry (F11 "Enable Job Order Processing" on): Job Work Out / In Order,
 * Material Out, Material In. Same look and keys as the other inventory vouchers
 * (vouchers/inventory/InventoryForm.tsx, whose item grid it uses):
 *
 *   [ Job Work Out Order ] No. 1                                       1-Apr-26
 *   Party A/c name        : Stitching Unit A                            Wednesday
 *   Job worker's godown   : Stitching Unit A
 *   Nature of processing  : Stitching
 *   ── Finished Goods ──────────────────────────────────────────────────────────
 *   Name of Item            Due on      Quantity      Rate   per      Amount
 *   ── Components (Bill of Materials) ─────────────────────────────────────────
 *   Narration:
 *
 * Material In / Out pick the order in "Order No." (only orders with something pending);
 * the first grid then starts with what is pending and the second grid (components
 * consumed) follows the finished quantities.
 *
 * Keys: Enter moves on (End of List leaves a grid), Ctrl+A accept, Esc quit (Quit? when
 * changed), F2 date, F4–F10 / Alt / Ctrl voucher keys switch type, Ctrl+D remove line,
 * Alt+D delete, Alt+X cancel, Alt+2 duplicate, Alt+A add, Alt+I insert, Ctrl+R / Alt+R
 * retrieve narration, Ctrl+L optional, Alt+S stock query, PgUp/PgDn, Ctrl+P print,
 * Ctrl+Enter alter the master in the field.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import {
  JOB_WORK_BASES,
  orderKindOf,
  orderStatus,
  pendingJobOrders,
  type JobKind,
} from '@/lib/tally/engine/job-work';
import { formatDate, formatDrCr, weekday } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, TallyRecord, VoucherBase } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { changeDate } from '../../ui/Dialogs';
import { FieldRow, SelectInput, TextInput, TForm, useForm, withNone } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { renumberForInsert } from '../vouchers/accounting/logic';
import { printVoucher } from '../vouchers/extras';
import { createInventoryMaster } from '../vouchers/inventory/create';
import { ItemGrid, type GridColumns, type GridHandlers } from '../vouchers/inventory/ItemGrid';
import {
  defaultRate,
  lineAmount,
  mainGodownId,
  qtyText,
  VOUCHER_SWITCH_KEYS,
  withTrailing,
  type DraftLine,
  type Section,
} from '../vouchers/inventory/model';
import { rememberVoucherType } from '../vouchers/lastType';
import type { VoucherParams } from '../vouchers/VoucherRouter';
import {
  applyOrder,
  buildJobVoucher,
  draftKind,
  emptyJobDraft,
  hasSecondGrid,
  isOrderBase,
  jobDraftFromVoucher,
  jobNegativeStock,
  regenComponents,
  regenConsumption,
  validateJobDraft,
  type JobDraft,
} from './logic';

const PARTY_GROUPS = ['Sundry Creditors', 'Sundry Debtors', 'Branch / Divisions'];
// Label column: scales with the window (fonts do), never narrower than a phone needs.
const LW = 'max(165px, calc(var(--t-u, 1px) * 260))';

/** Inventory keys shown on the right bar (the accounting ones are F4–F9). */
const BAR_SWITCH_KEYS = VOUCHER_SWITCH_KEYS.filter(
  (k) => !k.combo.startsWith('Alt+F5') && !k.combo.startsWith('Alt+F6'),
);

function slug(base: VoucherBase): string {
  return base.toLowerCase().replace(/[^a-z]+/g, '-');
}

function focusEl(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  el.focus();
  if (el instanceof HTMLInputElement) el.select();
}

/** Hands the enclosing TForm's API to the form owner. */
function FormBridge({ apiRef }: { apiRef: { current: ReturnType<typeof useForm> } }) {
  const form = useForm();
  useLayoutEffect(() => {
    apiRef.current = form;
  });
  return null;
}

/** Pane titles of the two grids. */
function gridTitles(base: VoucherBase, kind: JobKind | null): [string, string] {
  switch (base) {
    case 'Job Work Out Order':
      return ['Finished Goods (to be received)', 'Components (to be sent)'];
    case 'Job Work In Order':
      return ['Finished Goods (to be delivered)', "Principal's Components (to be received)"];
    case 'Material Out':
      return kind === 'in'
        ? ['Finished Goods (delivered to the principal)', "Principal's Material Consumed"]
        : ['Material Sent', ''];
    default:
      return kind === 'out'
        ? [
            'Received (finished goods, unused components, scrap)',
            "Components Consumed (at job worker's godown)",
          ]
        : ['Material Received', ''];
  }
}

/** The godown with the party's name (the job worker's / principal's location), if any. */
function partyGodown(books: Books, partyId: string | null): string | null {
  const name = partyId ? books.ledgers.get(partyId)?.data.name.toLowerCase() : undefined;
  if (!name) return null;
  for (const g of books.godowns.values()) if (g.data.name.toLowerCase() === name) return g.id;
  return null;
}

function godownLabel(base: VoucherBase, kind: JobKind | null, hasOrder: boolean): string {
  if (kind === 'in') return "Principal's godown";
  if (base === 'Material Out' && !hasOrder) return 'Destination godown';
  return "Job worker's godown";
}

function initialDraft(
  books: Books,
  vt: TallyRecord<'voucherType'>,
  params: VoucherParams,
  today: ISODate,
): JobDraft {
  const base = vt.data.base;
  if (params.voucherId) {
    const v = books.voucherById.get(params.voucherId);
    if (v) return jobDraftFromVoucher(base, v.data);
  }
  let number = vt.data.numbering === 'none' ? '' : books.nextVoucherNumber(vt.id);
  if (params.duplicateOf) {
    const v = books.voucherById.get(params.duplicateOf);
    if (v) return { ...jobDraftFromVoucher(base, v.data, { duplicate: true }), number };
  }
  let date = params.date ?? today;
  if (params.insertBefore) {
    const v = books.voucherById.get(params.insertBefore);
    if (v) date = v.data.date;
    if (v && v.data.voucherTypeId === vt.id && vt.data.numbering === 'automatic') number = v.data.number;
  }
  return emptyJobDraft(number, date);
}

/**
 * VoucherRouter: Job Work Orders and Material In / Out open here when F11 "Enable Job Order
 * Processing" is on, or when the voucher being opened was made here (has job work details).
 * Otherwise Material In / Out stay plain inventory notes.
 */
export function usesJobWorkEntry(books: Books, base: VoucherBase, params: VoucherParams): boolean {
  if (!JOB_WORK_BASES.has(base)) return false;
  if (books.data.features.jobWork) return true;
  const id = params.voucherId ?? params.duplicateOf;
  return Boolean(id && books.voucherById.get(id)?.data.jobWork);
}

/** Entry screen (VoucherRouter): remounts a fresh form after each voucher saved in creation. */
export function JobWorkVoucher({ params, voucherTypeId }: { params: VoucherParams; voucherTypeId: string }) {
  const books = useBooks();
  const [round, setRound] = useState<{ n: number; date: ISODate | null }>({ n: 0, date: null });
  const vt = books.voucherTypes.get(voucherTypeId);
  if (!vt) return <div className="t-missing">Voucher type not found.</div>;
  if (params.voucherId && !books.voucherById.has(params.voucherId)) {
    return (
      <div className="t-missing" data-testid="t-ivch-missing">
        <p>This voucher no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  const formParams: VoucherParams = round.n === 0 ? params : { voucherTypeId, date: round.date ?? undefined };
  return (
    <JobWorkForm
      key={`${voucherTypeId}|${round.n}`}
      params={formParams}
      voucherTypeId={voucherTypeId}
      onSaved={(date) => setRound((r) => ({ n: r.n + 1, date }))}
    />
  );
}

function JobWorkForm({
  params,
  voucherTypeId,
  onSaved,
}: {
  params: VoucherParams;
  voucherTypeId: string;
  onSaved: (date: ISODate) => void;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const vt = books.voucherTypes.get(voucherTypeId)!;
  const base = vt.data.base;
  const isOrder = isOrderBase(base);
  const original = params.voucherId ? books.voucherById.get(params.voucherId) : undefined;
  const altering = Boolean(original);
  const numbering = vt.data.numbering;
  const insertBefore =
    !altering && params.insertBefore ? books.voucherById.get(params.insertBefore) : undefined;
  const inserting = numbering === 'automatic' && insertBefore?.data.voucherTypeId === vt.id;
  const autoNumber = numbering === 'automatic' && !altering && !inserting;
  const allowNarration = vt.data.allowNarration !== false;
  const formApi = useRef<ReturnType<typeof useForm>>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<JobDraft>(() => initialDraft(books, vt, params, app.date));
  const [dirty, setDirty] = useState(false);

  useTitle(`${isOrder ? 'Order' : 'Inventory'} Voucher ${altering ? 'Alteration' : 'Creation'}`);

  const date = draft.date;
  const nextNumber = books.nextVoucherNumber(vt.id);
  const shownNumber = autoNumber ? nextNumber : draft.number;
  const defaultGodown = useMemo(() => mainGodownId(books), [books]);
  const kind = draftKind(books, base, draft);
  const second = hasSecondGrid(base, kind);
  const [title1, title2] = gridTitles(base, kind);

  /* -------------------------------------------------------------- lists */

  const itemOptions = useMemo<ListOption[]>(() => {
    const items = [...books.stockItems.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    return withNone(
      items.map((i) => ({
        id: i.id,
        label: i.data.name,
        sub: qtyText(books, i.id, books.stockBalance(i.id, date).qty),
      })),
      '♦ End of List',
    );
  }, [books, date]);

  const godownList = useMemo(
    () =>
      [...books.godowns.values()].sort((a, b) =>
        a.id === defaultGodown ? -1 : b.id === defaultGodown ? 1 : a.data.name.localeCompare(b.data.name),
      ),
    [books, defaultGodown],
  );

  const godownOptions = useMemo<ListOption[]>(
    () =>
      godownList.map((g) => ({
        id: g.id,
        label: g.data.name,
        sub: g.data.thirdPartyWithUs
          ? 'Third party stock with us'
          : g.data.thirdParty
            ? 'Our stock with third party'
            : undefined,
      })),
    [godownList],
  );

  const partyOptions = useMemo<ListOption[]>(() => {
    const ids = new Set<string>();
    for (const name of PARTY_GROUPS) {
      const g = books.groupByName(name);
      if (g) for (const id of books.ledgersUnder(g.id)) ids.add(id);
    }
    const pool = ids.size ? [...ids].map((id) => books.ledgers.get(id)!) : [...books.ledgers.values()];
    return pool
      .filter(Boolean)
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((l) => ({ id: l.id, label: l.data.name, sub: books.groups.get(l.data.groupId ?? '')?.data.name }));
  }, [books]);

  const orderOptions = useMemo<ListOption[]>(() => {
    if (isOrder) return [];
    const list = pendingJobOrders(books, date, draft.partyLedgerId, draft.orderId);
    return withNone(
      list.map((s) => ({
        id: s.orderId,
        label: s.number,
        sub: `${s.kind === 'out' ? 'Job Work Out Order' : 'Job Work In Order'} · ${formatDate(s.date)}`,
      })),
      '♦ Not Applicable',
    );
  }, [books, date, draft.partyLedgerId, draft.orderId, isOrder]);

  /* ------------------------------------------------------------- editing */

  const change = useCallback(
    (fn: (d: JobDraft) => JobDraft) => {
      setDraft(fn);
      setDirty(true);
    },
    [setDraft, setDirty],
  );

  /** Re-fill the second grid after the first one changed (BoM / consumption). */
  const refill = useCallback(
    (d: JobDraft) => (isOrder ? regenComponents(books, d) : regenConsumption(books, base, d)),
    [books, base, isOrder],
  );

  const update = useCallback(
    (section: Section, index: number, fn: (line: DraftLine) => DraftLine) => {
      change((d) => {
        const lines = d[section];
        const cur = lines[index];
        if (!cur) return d;
        const next = fn(cur);
        if (next === cur) return d;
        const copy = lines.slice();
        copy[index] = next;
        let out: JobDraft = { ...d, [section]: withTrailing(copy) };
        if (section === 'dest' && out.auto[next.key]) {
          // A line the user changed is theirs from now on.
          const auto = { ...out.auto };
          delete auto[next.key];
          out = { ...out, auto };
        }
        if (section === 'source' && (next.qty !== cur.qty || next.itemId !== cur.itemId)) out = refill(out);
        return out;
      });
    },
    [change, refill],
  );

  const focusLater = useCallback((selector: string) => {
    queueMicrotask(() => focusEl(rootRef.current?.querySelector(selector)));
  }, []);

  const handlers = useMemo<GridHandlers>(
    () => ({
      setItem(section, index, itemId) {
        update(section, index, (l) => {
          if (l.itemId === itemId) return l;
          const item = books.stockItems.get(itemId)?.data;
          const rate =
            isOrder && section === 'source'
              ? (item?.standardCost ?? 0)
              : defaultRate(books, itemId, date, 'average');
          const perUnitId = item?.unitId ?? null;
          // Consumption and the principal's material sit in the job worker's / principal's godown.
          const atJobGodown = section === 'dest' || kind === 'in';
          const godownId = l.godownId ?? (atJobGodown ? (draft.jobGodownId ?? defaultGodown) : defaultGodown);
          return {
            ...l,
            itemId,
            perUnitId,
            rate,
            godownId: isOrder ? null : godownId,
            dueOn: l.dueOn ?? (isOrder && section === 'source' ? date : null),
            amount: lineAmount(item, l.qty, rate, perUnitId),
          };
        });
      },
      update,
      end(section) {
        if (section === 'source' && second) focusLater('[data-section="dest"] [data-tfield]');
        else if (allowNarration) focusLater('[data-jw-narration] [data-tfield]');
        else queueMicrotask(() => formApi.current?.accept(true));
      },
      createItem: (typed) => createInventoryMaster(app, 'stockItem', typed),
      createGodown: (typed) => createInventoryMaster(app, 'godown', typed),
    }),
    [
      update,
      books,
      date,
      isOrder,
      kind,
      draft.jobGodownId,
      defaultGodown,
      second,
      focusLater,
      allowNarration,
      app,
    ],
  );

  const pickOrder = (orderId: string | null) => {
    change((d) => {
      if ((orderId ?? null) === d.orderId) return d;
      return applyOrder(books, base as 'Material Out' | 'Material In', d, orderId, defaultGodown);
    });
  };

  /* -------------------------------------------------------------- accept */

  const toRecord = (d: JobDraft, id: string): TallyRecord<'voucher'> => ({
    id,
    companyId: books.companyId,
    kind: 'voucher',
    data: buildJobVoucher(books, d, {
      voucherTypeId: vt.id,
      base,
      defaultGodownId: defaultGodown,
      existing: original?.data,
    }),
    deleted: false,
    updatedAt: new Date().toISOString(),
  });

  const focusRow = (section: Section, index: number) =>
    focusEl(
      rootRef.current?.querySelector(
        `[data-ivch-row][data-section="${section}"][data-index="${index}"] [data-tfield]`,
      ),
    );

  const accept = async (): Promise<boolean | void> => {
    const final: JobDraft = autoNumber ? { ...draft, number: nextNumber } : draft;
    const problem = validateJobDraft(books, base, final, { numberRequired: numbering === 'manual' });
    if (problem) {
      app.notify(problem.message, 'error');
      if (problem.section !== undefined && problem.index !== undefined)
        focusRow(problem.section, problem.index);
      return false;
    }
    if (numbering === 'manual' && vt.data.preventDuplicates) {
      const clash = books.vouchers.find(
        (v) =>
          v.data.voucherTypeId === vt.id &&
          v.id !== original?.id &&
          v.data.number.trim() === final.number.trim(),
      );
      if (clash) {
        app.notify(`Voucher No. ${final.number} already exists.`, 'error');
        return false;
      }
    }
    const record = toRecord(final, original?.id ?? newId());
    if (!isOrder) {
      const negatives = jobNegativeStock(books, record.data, original);
      if (negatives.length) {
        const n = negatives[0]!;
        const name = books.stockItems.get(n.itemId)?.data.name ?? '';
        const where = n.godownId ? ` in ${books.godowns.get(n.godownId)?.data.name ?? ''}` : '';
        const more = negatives.length > 1 ? ` (and ${negatives.length - 1} more)` : '';
        const yes = await app.confirm(
          `Negative stock: ${name}${where} will be ${qtyText(books, n.itemId, n.qty)}${more}. Accept anyway?`,
          { title: 'Negative Stock', defaultYes: false },
        );
        if (!yes) return false;
      }
    }
    const data = record.data;
    if (inserting) app.store.putMany([...renumberForInsert(books, vt.id, data.number), record]);
    else app.store.put(record);
    if (vt.data.printAfterSave) printVoucher(app, books, record);
    if (!original) rememberVoucherType(record.companyId, vt.id);
    if (original) {
      app.notify(`${vt.data.name} No. ${data.number} altered.`, 'success');
      nav.pop();
    } else if (params.insertBefore || params.duplicateOf) {
      app.notify(`${vt.data.name} No. ${data.number} saved.`, 'success');
      nav.pop();
    } else {
      app.notify(`${vt.data.name} No. ${data.number} saved.`, 'success');
      onSaved(data.date);
    }
  };

  /* ---------------------------------------------------------------- keys */

  const leave = async (fn: () => void) => {
    if (dirty && !(await app.confirm('Quit?', { defaultYes: true }))) return;
    fn();
  };

  const focusedRow = (): { section: Section; index: number } | null => {
    const el = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ivch-row]');
    if (!el || !rootRef.current?.contains(el)) return null;
    return { section: el.dataset.section as Section, index: Number(el.dataset.index) };
  };

  const removeLine = () => {
    const row = focusedRow();
    if (!row) {
      app.notify('Move to an item line to remove it (Ctrl+D).');
      return;
    }
    const line = draft[row.section][row.index];
    if (!line?.itemId) return;
    flushSync(() =>
      change((d) => {
        const out: JobDraft = {
          ...d,
          [row.section]: withTrailing(d[row.section].filter((_, i) => i !== row.index)),
        };
        return row.section === 'source' ? refill(out) : out;
      }),
    );
    focusRow(row.section, row.index);
  };

  const changeVoucherDate = async () => {
    const d = await changeDate(app, draft.date, 'Change Voucher Date');
    if (!d || d === draft.date) return;
    setDraft((x) => ({ ...x, date: d }));
    if (altering) setDirty(true);
    else app.setDate(d);
  };

  const switchTo = (target: VoucherBase, label: string) => {
    if (altering) {
      app.notify('The voucher type cannot be changed while altering.', 'error');
      return;
    }
    if (target === base) return;
    const active = [...books.voucherTypes.values()].some((t) => t.data.base === target && t.data.isActive);
    if (!active) {
      app.notify(`${label} vouchers are not active. Activate the voucher type to use it.`, 'error');
      return;
    }
    void leave(() => nav.replace('voucher.entry', { base: target, date: draft.date }));
  };

  const retrieveNarration = (sameParty: boolean) => {
    if (!allowNarration) {
      app.notify(`Narration is not allowed in ${vt.data.name}.`);
      return;
    }
    for (let i = books.vouchers.length - 1; i >= 0; i--) {
      const v = books.vouchers[i]!;
      if (v.id === original?.id || !v.data.narration) continue;
      if (
        sameParty
          ? !draft.partyLedgerId || v.data.partyLedgerId !== draft.partyLedgerId
          : v.data.voucherTypeId !== vt.id
      )
        continue;
      const text = v.data.narration;
      change((d) => ({ ...d, narration: text }));
      focusLater('[data-jw-narration] [data-tfield]');
      return;
    }
    app.notify(sameParty ? 'No earlier narration for this party.' : `No earlier ${vt.data.name} narration.`);
  };

  const step = (dir: -1 | 1) => {
    const list = books.vouchers;
    const idx = original ? list.findIndex((v) => v.id === original.id) : list.length;
    const target = list[idx + dir];
    if (!target) {
      app.notify(dir < 0 ? 'This is the first voucher.' : 'This is the last voucher.');
      return;
    }
    void leave(() => nav.replace('voucher.entry', { voucherId: target.id }));
  };

  const deleteVoucher = async () => {
    if (!original) return;
    const used = isOrder && (orderStatus(books, original.id, '9999-12-31')?.movements.length ?? 0) > 0;
    const question = used
      ? 'Material In / Out vouchers are entered against this order. Delete it anyway?'
      : 'Delete?';
    if (!(await app.confirm(question, { defaultYes: false }))) return;
    app.store.remove(original.id);
    app.notify(`${vt.data.name} No. ${original.data.number} deleted.`, 'success');
    nav.pop();
  };

  const cancelVoucher = async () => {
    if (!original) return;
    if (original.data.isCancelled) {
      app.notify('This voucher is already cancelled.');
      return;
    }
    if (!(await app.confirm(`Cancel ${vt.data.name} No. ${original.data.number}?`, { defaultYes: false })))
      return;
    app.store.put({
      ...original,
      data: { ...original.data, isCancelled: true, alteredAt: new Date().toISOString() },
    });
    app.notify(`${vt.data.name} No. ${original.data.number} cancelled.`, 'success');
    nav.pop();
  };

  useKeys((k) => {
    const sw = VOUCHER_SWITCH_KEYS.find((x) => x.combo === k.combo);
    if (sw) {
      switchTo(sw.base, sw.label);
      return true;
    }
    switch (k.combo) {
      case 'F2':
        void changeVoucherDate();
        return true;
      case 'F10':
        if (altering) app.notify('The voucher type cannot be changed while altering.', 'error');
        else void leave(() => nav.replace('voucher.other', { date: draft.date, current: vt.id }));
        return true;
      case 'Ctrl+D':
        removeLine();
        return true;
      case 'Alt+D':
        if (altering) void deleteVoucher();
        return true;
      case 'Alt+X':
        if (altering) void cancelVoucher();
        return true;
      case 'Alt+2':
        if (original) void leave(() => nav.replace('voucher.entry', { duplicateOf: original.id }));
        return true;
      case 'Alt+A':
        if (original)
          void leave(() => nav.replace('voucher.entry', { voucherTypeId: vt.id, date: original.data.date }));
        return altering;
      case 'Alt+I':
        if (original)
          void leave(() => nav.replace('voucher.entry', { insertBefore: original.id, voucherTypeId: vt.id }));
        return altering;
      case 'Ctrl+R':
        retrieveNarration(false);
        return true;
      case 'Alt+R':
        retrieveNarration(true);
        return true;
      case 'Ctrl+L':
        change((d) => ({ ...d, isOptional: !d.isOptional }));
        return true;
      case 'Alt+S': {
        const row = focusedRow();
        const itemId = row ? draft[row.section][row.index]?.itemId : null;
        nav.push('report.stock-query', itemId ? { itemId, date: draft.date } : { date: draft.date });
        return true;
      }
      case 'PageUp':
        step(-1);
        return true;
      case 'PageDown':
        step(1);
        return true;
      case 'Ctrl+P': {
        const final: JobDraft = autoNumber ? { ...draft, number: nextNumber } : draft;
        printVoucher(app, books, toRecord(final, original?.id ?? 'unsaved'));
        return true;
      }
      case 'Ctrl+Enter': {
        const host = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
          '[data-ivch-master]',
        );
        const [k2, id] = (host?.dataset.ivchMaster ?? '').split(':');
        if (!k2 || !id) return false;
        nav.push(`${k2}.alter`, { id });
        return true;
      }
    }
    return false;
  });

  useKeys(
    (k) => {
      if (k.combo !== 'PageUp' && k.combo !== 'PageDown') return false;
      step(k.combo === 'PageDown' ? 1 : -1);
      return true;
    },
    { active: altering, priority: PRIORITY.popup + 1 },
  );

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'F4', label: 'Contra', disabled: altering },
    { key: 'F5', label: 'Payment', disabled: altering },
    { key: 'F6', label: 'Receipt', disabled: altering },
    { key: 'F7', label: 'Journal', disabled: altering },
    { key: 'F8', label: 'Sales', disabled: altering },
    { key: 'F9', label: 'Purchase', disabled: altering },
    { key: 'F10', label: 'Other Vouchers', disabled: altering },
    { key: '-', label: '' },
    ...BAR_SWITCH_KEYS.filter((k) => !/^F\d+$/.test(k.combo)).map((k) => ({
      key: k.combo,
      label: k.label,
      disabled: altering || k.base === base,
    })),
    { key: '-', label: '' },
    { key: 'Ctrl+L', label: draft.isOptional ? 'Regular' : 'Optional' },
    { key: 'Alt+S', label: 'Stock Query' },
    { key: 'Ctrl+R', label: 'Retrieve Narration' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Ctrl+P', label: 'Print' },
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: 'Alt+D', label: 'Delete', disabled: !altering },
    { key: 'Alt+X', label: 'Cancel Vch', disabled: !altering },
    { key: 'Alt+2', label: 'Duplicate', disabled: !altering },
    { key: 'Alt+A', label: 'Add Vch', disabled: !altering },
    { key: 'Alt+I', label: 'Insert Vch', disabled: !altering },
  ]);

  /* -------------------------------------------------------------- render */

  const partyBalance = draft.partyLedgerId ? books.ledgerBalance(draft.partyLedgerId, date) : 0;
  const firstCols = useMemo<GridColumns>(() => ({ godown: !isOrder, dueOn: isOrder }), [isOrder]);
  const secondCols = useMemo<GridColumns>(() => ({ godown: !isOrder, dueOn: false }), [isOrder]);
  const noWarnings = useMemo(() => new Map<number, string>(), []);
  const gridProps = { books, date, itemOptions, godownList, handlers, warnings: noWarnings };
  const orderKind = isOrder ? orderKindOf(base) : kind;
  const showGodown = isOrder || kind !== null || base === 'Material Out';
  const showNature = base === 'Job Work Out Order' || (base === 'Material In' && kind === 'out');

  return (
    <TForm
      onAccept={accept}
      dirty={dirty}
      className={`t-ivch t-ivch--${isOrder ? 'order' : 'note'}`}
      testId="t-ivch"
    >
      <div ref={rootRef} className="t-ivch-body" data-base={slug(base)} data-testid={`t-jw-${slug(base)}`}>
        <div className="t-ivch-head">
          <div className="t-ivch-head-left">
            <span className="t-ivch-type" data-testid="t-ivch-type">
              {vt.data.name}
            </span>
            {numbering !== 'none' ? (
              <>
                <span className="t-ivch-no-label">No.</span>
                {numbering === 'manual' ? (
                  <span className="t-ivch-no-input">
                    <TextInput
                      bare
                      label="Voucher No."
                      value={draft.number}
                      onChange={(v) => change((d) => ({ ...d, number: v }))}
                      required="Voucher number cannot be empty"
                      testId="t-ivch-number-input"
                    />
                  </span>
                ) : (
                  <span className="t-ivch-no" data-testid="t-ivch-number">
                    {shownNumber}
                  </span>
                )}
              </>
            ) : null}
            {draft.isOptional ? <span className="t-ivch-flag">Optional</span> : null}
            {original?.data.isCancelled ? <span className="t-ivch-flag is-cancelled">Cancelled</span> : null}
          </div>
          <button
            type="button"
            className="t-ivch-date"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void changeVoucherDate()}
            title="Change voucher date (F2)"
            data-testid="t-ivch-date"
          >
            <span className="t-ivch-date-d">{formatDate(date)}</span>
            <span className="t-ivch-date-w">{weekday(date)}</span>
          </button>
        </div>

        <div className="t-ivch-party">
          <div data-ivch-master={draft.partyLedgerId ? `ledger:${draft.partyLedgerId}` : undefined}>
            <SelectInput
              label="Party A/c name"
              title="List of Ledger Accounts"
              options={partyOptions}
              value={draft.partyLedgerId}
              onChange={(id) =>
                change((d) =>
                  id === d.partyLedgerId
                    ? d
                    : {
                        ...d,
                        partyLedgerId: id,
                        orderId: isOrder ? d.orderId : null,
                        // A godown named after the job worker / principal is its godown.
                        jobGodownId: d.jobGodownId ?? partyGodown(books, id),
                      },
                )
              }
              required="Party A/c name cannot be empty"
              labelWidth={LW}
              testId="t-jw-party"
            />
          </div>
          <FieldRow label="Current balance" labelWidth={LW} className="t-ivch-curbal">
            <span data-testid="t-jw-party-balance">
              {draft.partyLedgerId ? formatDrCr(partyBalance) : ''}
            </span>
          </FieldRow>
          {!isOrder ? (
            <SelectInput
              label="Order No."
              title="List of Job Work Orders"
              options={orderOptions}
              value={draft.orderId}
              emptyLabel="♦ Not Applicable"
              onChange={(id) => pickOrder(id && id !== '__none__' ? id : null)}
              labelWidth={LW}
              testId="t-jw-order"
            />
          ) : null}
          {showGodown ? (
            <div data-ivch-master={draft.jobGodownId ? `godown:${draft.jobGodownId}` : undefined}>
              <SelectInput
                label={godownLabel(base, orderKind, Boolean(draft.orderId))}
                title="List of Godowns"
                options={withNone(godownOptions, '♦ Not Applicable')}
                value={draft.jobGodownId}
                emptyLabel="♦ Not Applicable"
                onChange={(id) =>
                  change((d) => {
                    const next = { ...d, jobGodownId: id && id !== '__none__' ? id : null };
                    return isOrder ? next : regenConsumption(books, base, next);
                  })
                }
                onCreate={(typed) => createInventoryMaster(app, 'godown', typed)}
                createLabel="Create Godown"
                labelWidth={LW}
                testId="t-jw-godown"
              />
            </div>
          ) : null}
          {showNature ? (
            <TextInput
              label="Nature of processing"
              value={draft.nature}
              onChange={(v) => change((d) => ({ ...d, nature: v }))}
              labelWidth={LW}
              testId="t-jw-nature"
            />
          ) : null}
          <TextInput
            label={isOrder ? 'Reference no.' : 'Challan / Reference no.'}
            value={draft.reference}
            onChange={(v) => change((d) => ({ ...d, reference: v }))}
            labelWidth={LW}
            testId="t-jw-reference"
          />
        </div>

        <div className="t-ivch-grids">
          <ItemGrid {...gridProps} section="source" title={title1} columns={firstCols} lines={draft.source} />
          {second ? (
            <ItemGrid {...gridProps} section="dest" title={title2} columns={secondCols} lines={draft.dest} />
          ) : null}
        </div>

        {allowNarration ? (
          <div className="t-ivch-foot" data-jw-narration="">
            <TextInput
              label="Narration"
              value={draft.narration}
              onChange={(v) => change((d) => ({ ...d, narration: v }))}
              labelWidth={90}
              testId="t-jw-narration"
            />
          </div>
        ) : null}
      </div>
      <FormBridge apiRef={formApi} />
    </TForm>
  );
}
