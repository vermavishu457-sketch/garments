'use client';

/**
 * Inventory Voucher Creation / Alteration (TallyPrime look):
 *
 *   [ Stock Journal ] No. 3                                         4-Dec-26
 *                                                                    Friday
 *   ── Source (Consumption) ─────────────────────────────────────────────────
 *   Name of Item            Godown          Quantity      Rate  per    Amount
 *   ── Destination (Production) ─────────────────────────────────────────────
 *   …
 *   Narration:
 *
 * Layouts by base (see ./model.ts): stock-journal (two panes), physical (counted
 * quantities), note (party + items; Delivery/Receipt Note, Rejections, Material
 * In/Out) and order (party + items with Due on; Sales/Purchase Order).
 *
 * Keys: Enter moves on (End of List leaves a grid, Enter on Narration → Accept?),
 * Ctrl+A accept, Esc quit (Quit? when changed), F2 voucher date, F4–F10 and the
 * Alt/Ctrl variants switch voucher type, Ctrl+D remove line, Alt+D delete,
 * Alt+X cancel, Alt+2 duplicate, Ctrl+R / Alt+R retrieve narration,
 * Ctrl+L optional, Alt+S stock query, PgUp/PgDn previous/next voucher.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import { formatDate, formatDrCr, weekday } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, TallyRecord, VoucherBase } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../../core/app';
import { useVoucherExport } from '../../../core/export';
import { PRIORITY, useKeys } from '../../../core/keys';
import { changeDate } from '../../../ui/Dialogs';
import { FieldRow, SelectInput, TextInput, TForm, useForm, withNone } from '../../../ui/Form';
import type { ListOption } from '../../../ui/ListPopup';
import { fillFromBom } from '../../adv-inventory/bom';
import { openManufacturingDetails } from '../../tools/dialogs';
import { renumberForInsert } from '../accounting/logic';
import { printVoucher } from '../extras';
import type { VoucherParams } from '../VoucherRouter';
import { createInventoryMaster } from './create';
import { rememberVoucherType } from '../lastType';
import { useEditLogButton } from '../../edit-log/EditLogButton';
import { canRemove, canWrite } from '../../security/ui';
import { ItemGrid, type GridColumns, type GridHandlers } from './ItemGrid';
import {
  buildVoucher,
  defaultRate,
  draftFromVoucher,
  emptyDraft,
  inventoryInfo,
  lineAmount,
  mainGodownId,
  negativeStock,
  qtyText,
  validateDraft,
  VOUCHER_SWITCH_KEYS,
  withTrailing,
  type Draft,
  type DraftLine,
  type InventoryBaseInfo,
  type Section,
} from './model';

/** Ledger groups offered in "Party A/c name". */
const PARTY_GROUPS = [
  'Sundry Debtors',
  'Sundry Creditors',
  'Cash-in-Hand',
  'Bank Accounts',
  'Bank OD A/c',
  'Branch / Divisions',
];

/** Inventory keys shown on the right bar (the accounting ones are F4–F9). */
const BAR_SWITCH_KEYS = VOUCHER_SWITCH_KEYS.filter(
  (k) => !k.combo.startsWith('Alt+F5') && !k.combo.startsWith('Alt+F6'),
);

export interface InventoryFormProps {
  params: VoucherParams;
  voucherTypeId: string;
  /** Creation: called after a voucher was saved; the parent mounts a fresh voucher. */
  onSaved: (date: ISODate) => void;
}

function slug(base: VoucherBase): string {
  return base.toLowerCase().replace(/[^a-z]+/g, '-');
}

function initialDraft(
  books: Books,
  vt: TallyRecord<'voucherType'>,
  meta: InventoryBaseInfo,
  params: VoucherParams,
  today: ISODate,
): Draft {
  if (params.voucherId) {
    const v = books.voucherById.get(params.voucherId);
    if (v) return draftFromVoucher(v.data, meta.layout);
  }
  let number = vt.data.numbering === 'none' ? '' : books.nextVoucherNumber(vt.id);
  if (params.duplicateOf) {
    const v = books.voucherById.get(params.duplicateOf);
    if (v) return { ...draftFromVoucher(v.data, meta.layout, { duplicate: true }), number };
  }
  let date = params.date ?? today;
  if (params.insertBefore) {
    const v = books.voucherById.get(params.insertBefore);
    if (v) date = v.data.date;
    // Automatic numbering: the inserted voucher takes that number (later ones move up on saving).
    if (v && v.data.voucherTypeId === vt.id && vt.data.numbering === 'automatic') number = v.data.number;
  }
  return emptyDraft(number, date);
}

/** Hands the enclosing TForm's API to the form owner (e.g. "Accept ?" when there is no Narration). */
function FormBridge({ apiRef }: { apiRef: { current: ReturnType<typeof useForm> } }) {
  const form = useForm();
  useLayoutEffect(() => {
    apiRef.current = form;
  });
  return null;
}

function focusEl(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  el.focus();
  if (el instanceof HTMLInputElement) el.select();
}

export function InventoryForm({ params, voucherTypeId, onSaved }: InventoryFormProps) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const vt = books.voucherTypes.get(voucherTypeId)!;
  const base = vt.data.base;
  const meta = inventoryInfo(base)!;
  const original = params.voucherId ? books.voucherById.get(params.voucherId) : undefined;
  const altering = Boolean(original);
  const numbering = vt.data.numbering;
  // Alt+I: a new voucher inserted before one of this type (automatic numbering takes its number).
  const insertBefore =
    !altering && params.insertBefore ? books.voucherById.get(params.insertBefore) : undefined;
  const inserting = numbering === 'automatic' && insertBefore?.data.voucherTypeId === vt.id;
  const autoNumber = numbering === 'automatic' && !altering && !inserting;
  // Voucher Type "Allow narration in voucher" (missing = Yes).
  const allowNarration = vt.data.allowNarration !== false;
  const formApi = useRef<ReturnType<typeof useForm>>(null);
  const usesParty = meta.layout === 'note' || meta.layout === 'order';

  const [draft, setDraft] = useState<Draft>(() => initialDraft(books, vt, meta, params, app.date));
  const [dirty, setDirty] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useTitle(`${meta.family} Voucher ${altering ? 'Alteration' : 'Creation'}`);

  const date = draft.date;
  const nextNumber = useMemo(() => books.nextVoucherNumber(vt.id), [books, vt.id]);
  const shownNumber = autoNumber ? nextNumber : draft.number;
  const defaultGodown = useMemo(() => mainGodownId(books), [books]);
  const byGodown = books.godowns.size > 1;

  const columns = useMemo<GridColumns>(
    () => ({
      godown:
        meta.layout === 'stock-journal' ||
        meta.layout === 'physical' ||
        (meta.layout === 'note' && books.data.features.multipleGodowns && books.godowns.size > 1),
      dueOn: meta.layout === 'order',
    }),
    [meta.layout, books],
  );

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

  /* ------------------------------------------------------------- editing */

  const change = useCallback((fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
  }, []);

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
        const out = { ...d, [section]: withTrailing(copy) };
        // Bill of Materials (adv-inventory): a produced quantity fills the consumption lines.
        if (
          section === 'dest' &&
          meta.layout === 'stock-journal' &&
          (next.qty !== cur.qty || (next.itemId !== cur.itemId && next.qty))
        ) {
          return fillFromBom(books, out, out.date, defaultGodown) ?? out;
        }
        return out;
      });
    },
    [change, meta.layout, books, defaultGodown],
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
          const rate = defaultRate(books, itemId, date, meta.price);
          const perUnitId = item?.unitId ?? null;
          return {
            ...l,
            itemId,
            perUnitId,
            rate,
            godownId: l.godownId ?? defaultGodown,
            dueOn: l.dueOn ?? (meta.layout === 'order' ? date : null),
            amount: lineAmount(item, l.qty, rate, perUnitId),
          };
        });
      },
      update,
      end(section) {
        if (section === 'source' && meta.layout === 'stock-journal')
          focusLater('[data-section="dest"] [data-tfield]');
        else if (allowNarration) focusLater('[data-ivch-narration] [data-tfield]');
        // No Narration: the grid was the last field → "Accept ?".
        else queueMicrotask(() => formApi.current?.accept(true));
      },
      createItem: (typed) => createInventoryMaster(app, 'stockItem', typed),
      createGodown: (typed) => createInventoryMaster(app, 'godown', typed),
    }),
    [update, books, date, meta.price, meta.layout, defaultGodown, focusLater, app, allowNarration],
  );

  /* ------------------------------------------------------ negative stock */

  const warnings = useMemo(() => {
    const out: Record<Section, Map<number, string>> = { source: new Map(), dest: new Map() };
    for (const n of negativeStock(books, draft, base, original)) {
      const where = byGodown && n.godownId ? ` in ${books.godowns.get(n.godownId)?.data.name ?? ''}` : '';
      out[n.section].set(
        n.index,
        `Negative stock${where}: ${qtyText(books, n.itemId, n.qty)} after this voucher`,
      );
    }
    return out;
  }, [books, draft, base, original, byGodown]);

  /* -------------------------------------------------------------- accept */

  const toRecord = (d: Draft, id: string): TallyRecord<'voucher'> => ({
    id,
    companyId: books.companyId,
    kind: 'voucher',
    data: buildVoucher(d, {
      voucherTypeId: vt.id,
      base,
      defaultGodownId: defaultGodown,
      items: books.stockItems,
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
    const final: Draft = autoNumber ? { ...draft, number: nextNumber } : draft;
    const problem = validateDraft(books, final, base, {
      godownRequired: columns.godown,
      numberRequired: numbering === 'manual',
    });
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
    const negatives = negativeStock(books, final, base, original);
    if (negatives.length) {
      const n = negatives[0]!;
      const name = books.stockItems.get(n.itemId)?.data.name ?? '';
      const more = negatives.length > 1 ? ` (and ${negatives.length - 1} more)` : '';
      const yes = await app.confirm(
        `Negative stock: ${name} will be ${qtyText(books, n.itemId, n.qty)}${more}. Accept anyway?`,
        {
          title: 'Negative Stock',
          defaultYes: false,
        },
      );
      if (!yes) return false;
    }
    const record = toRecord(final, original?.id ?? newId());
    const data = record.data;
    // security: Access Denied (user role / back-dated days) before anything is written.
    if (!canWrite(app, inserting ? [...renumberForInsert(books, vt.id, data.number), record] : [record]))
      return false;
    if (inserting) app.store.putMany([...renumberForInsert(books, vt.id, data.number), record]);
    else app.store.put(record);
    if (vt.data.printAfterSave) printVoucher(app, books, record);
    if (!original) rememberVoucherType(record.companyId, vt.id);
    if (original) {
      app.notify(`${vt.data.name} No. ${data.number} altered.`, 'success');
      nav.pop();
    } else if (params.insertBefore || params.duplicateOf) {
      // Alt+I / Alt+2 came from a report or an alteration: go back there.
      app.notify(`${vt.data.name} No. ${data.number} saved.`, 'success');
      nav.pop();
    } else {
      app.notify(`${vt.data.name} No. ${data.number} saved.`, 'success');
      onSaved(data.date);
    }
  };

  /* ---------------------------------------------------------------- keys */

  /** Run `fn` after "Quit?" when the voucher has unsaved changes. */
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
      change((d) => ({
        ...d,
        [row.section]: withTrailing(d[row.section].filter((_, i) => i !== row.index)),
      })),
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
      focusLater('[data-ivch-narration] [data-tfield]');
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
    if (!canRemove(app, original)) return; // security: Access Denied
    if (!(await app.confirm('Delete?', { defaultYes: false }))) return;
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
    if (!canRemove(app, original, true)) return; // security: Access Denied
    if (!(await app.confirm(`Cancel ${vt.data.name} No. ${original.data.number}?`, { defaultYes: false })))
      return;
    app.store.put({
      ...original,
      data: { ...original.data, isCancelled: true, alteredAt: new Date().toISOString() },
    });
    app.notify(`${vt.data.name} No. ${original.data.number} cancelled.`, 'success');
    nav.pop();
  };

  // export-tools: Ctrl+E / Ctrl+M / Ctrl+Alt+W on this voucher export / share its PDF.
  useVoucherExport(() => ({
    books,
    voucher: toRecord(autoNumber ? { ...draft, number: nextNumber } : draft, original?.id ?? 'unsaved'),
  }));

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
        // Alteration: add a new voucher of this type on the same date.
        if (original)
          void leave(() => nav.replace('voucher.entry', { voucherTypeId: vt.id, date: original.data.date }));
        return altering;
      case 'Alt+I':
        // Alteration: insert a new voucher before this one (same date).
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
      case 'Alt+V': {
        // (tools) Manufacturing details from the produced quantity: the BoM of the Destination
        // (Production) item scaled to its quantity; Enter fills the Source (Consumption) lines.
        if (meta.layout !== 'stock-journal') return false;
        const row = focusedRow();
        const line =
          row?.section === 'dest' ? draft.dest[row.index] : draft.dest.find((l) => l.itemId && l.qty);
        if (!line?.itemId || !line.qty) {
          app.notify('Enter the item and quantity in Destination (Production), then press Alt+V.', 'error');
          return true;
        }
        void openManufacturingDetails(app, books, {
          itemId: line.itemId,
          qty: line.qty,
          date: draft.date,
          godownId: line.godownId ?? defaultGodown,
        }).then((ok) => {
          if (ok) change((d) => fillFromBom(books, d, d.date, defaultGodown) ?? d);
        });
        return true;
      }
      case 'Alt+S': {
        const row = focusedRow();
        const itemId = row ? draft[row.section][row.index]?.itemId : null;
        // Stock Query (adv-inventory): the item of the current line, else its item picker.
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
        const final: Draft = autoNumber ? { ...draft, number: nextNumber } : draft;
        printVoucher(app, books, toRecord(final, original?.id ?? 'unsaved'));
        return true;
      }
      case 'Ctrl+Enter': {
        // Alter the master in the current field (item / godown / party).
        const host = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
          '[data-ivch-master]',
        );
        const [kind, id] = (host?.dataset.ivchMaster ?? '').split(':');
        if (!kind || !id) return false;
        nav.push(`${kind}.alter`, { id });
        return true;
      }
    }
    return false;
  });

  // Alteration: PgUp / PgDn step to the previous / next voucher even while a field's list is open.
  useKeys(
    (k) => {
      if (k.combo !== 'PageUp' && k.combo !== 'PageDown') return false;
      step(k.combo === 'PageDown' ? 1 : -1);
      return true;
    },
    { active: altering, priority: PRIORITY.popup + 1 },
  );

  // Alt+Q: Edit Log of the voucher being altered (edit-log area).
  const editLogButtons = useEditLogButton(altering ? original?.id : null, { bar: 'bottom' });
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
    ...editLogButtons,
  ]);

  /* -------------------------------------------------------------- render */

  const partyBalance = draft.partyLedgerId ? books.ledgerBalance(draft.partyLedgerId, date) : 0;
  const gridProps = { columns, books, date, itemOptions, godownList, handlers };
  // Batch line of batch-wise items (adv-inventory); orders carry no batches.
  const batchOut = useMemo(
    () =>
      meta.layout === 'order'
        ? undefined
        : { inward: meta.layout === 'physical' || meta.inward, voucherId: original?.id },
    [meta.layout, meta.inward, original?.id],
  );
  const batchIn = useMemo(
    () => (meta.layout === 'stock-journal' ? { inward: true, voucherId: original?.id } : batchOut),
    [meta.layout, original?.id, batchOut],
  );

  return (
    <TForm onAccept={accept} dirty={dirty} className={`t-ivch t-ivch--${meta.layout}`} testId="t-ivch">
      <div ref={rootRef} className="t-ivch-body" data-base={slug(base)} data-testid={`t-ivch-${slug(base)}`}>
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
            {!books.data.features.inventory ? (
              <span className="t-ivch-flag is-muted">Inventory is not maintained (F11: Features)</span>
            ) : null}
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

        {usesParty ? (
          <div className="t-ivch-party">
            <div data-ivch-master={draft.partyLedgerId ? `ledger:${draft.partyLedgerId}` : undefined}>
              <SelectInput
                label="Party A/c name"
                title="List of Ledger Accounts"
                options={partyOptions}
                value={draft.partyLedgerId}
                onChange={(id) => change((d) => ({ ...d, partyLedgerId: id }))}
                required="Party A/c name cannot be empty"
                labelWidth={150}
                testId="t-ivch-party"
              />
            </div>
            <FieldRow label="Current balance" labelWidth={150} className="t-ivch-curbal">
              <span data-testid="t-ivch-party-balance">
                {draft.partyLedgerId ? formatDrCr(partyBalance) : ''}
              </span>
            </FieldRow>
            {meta.layout === 'note' ? (
              <TextInput
                label="Order no(s)."
                value={draft.orderNos}
                onChange={(v) => change((d) => ({ ...d, orderNos: v }))}
                labelWidth={150}
                testId="t-ivch-orders"
              />
            ) : null}
            <TextInput
              label="Reference no."
              value={draft.reference}
              onChange={(v) => change((d) => ({ ...d, reference: v }))}
              labelWidth={150}
              testId="t-ivch-reference"
            />
          </div>
        ) : null}

        <div className="t-ivch-grids">
          {meta.layout === 'stock-journal' ? (
            <>
              <ItemGrid
                {...gridProps}
                section="source"
                title="Source (Consumption)"
                lines={draft.source}
                warnings={warnings.source}
                batch={batchOut}
              />
              <ItemGrid
                {...gridProps}
                section="dest"
                title="Destination (Production)"
                lines={draft.dest}
                warnings={warnings.dest}
                batch={batchIn}
              />
            </>
          ) : (
            <ItemGrid
              {...gridProps}
              section="source"
              lines={draft.source}
              warnings={warnings.source}
              batch={batchOut}
            />
          )}
        </div>

        {allowNarration ? (
          <div className="t-ivch-foot" data-ivch-narration="">
            <TextInput
              label="Narration"
              value={draft.narration}
              onChange={(v) => change((d) => ({ ...d, narration: v }))}
              labelWidth={90}
              testId="t-ivch-narration"
            />
          </div>
        ) : null}
      </div>
      <FormBridge apiRef={formApi} />
    </TForm>
  );
}
