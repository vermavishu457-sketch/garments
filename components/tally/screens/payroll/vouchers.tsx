'use client';

/**
 * Payroll vouchers (routed from voucher.entry by VoucherRouter for the bases
 * 'Attendance' and 'Payroll').
 *
 * ATTENDANCE (non-accounting): employee → attendance/production type lines with
 * values, kept in voucher.attendance; no ledger entries (the books engine does not
 * post it). Ctrl+F "Attendance Auto Fill" fills one type for a group of employees.
 *
 * PAYROLL (Ctrl+F4): Account (Salary Payable / bank / cash), then employee →
 * pay head lines with amounts. Ctrl+F "Payroll Auto Fill" computes every
 * employee's pay from his Salary Details and the period's attendance. Saved as a
 * balanced accounting voucher (Dr earnings ledgers, Cr deduction ledgers, Cr the
 * account with the net pay) with the per-employee breakdown in voucher.payroll.
 *
 * Keys: Enter moves on; ♦ End of List on a pay head / attendance line goes to the
 * next employee, on an employee to Narration; Enter on Narration → Accept ?;
 * Ctrl+A accepts; F2 date; Ctrl+F auto fill; Ctrl+D removes the line (or the
 * employee); Ctrl+Enter alters the master under the cursor; alteration: Alt+D
 * delete, Alt+X cancel, PageUp/PageDown previous/next voucher. Voucher keys
 * (F4–F9, Alt+F5…, Ctrl+F4…, F10) switch the voucher type while creating.
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import {
  attendanceUnit,
  getPayroll,
  payHeadEffect,
  payrollLedgerEntries,
  payTotals,
  type Payroll,
} from '@/lib/tally/engine/payroll';
import { payrollStatutoryAutoFill } from '@/lib/tally/engine/payroll-statutory';
import { endOfMonth, formatAmount, formatDate, formatDrCr, startOfMonth, weekday } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, TallyRecord, Voucher, VoucherBase } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle, type TallyApp } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ButtonDef } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { changeDate } from '../../ui/Dialogs';
import {
  AmountInput,
  DateInput,
  FieldRow,
  NumberInput,
  SelectInput,
  TForm,
  useForm,
  withNone,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { openMasterCreateDialog } from '../masters/quick-create';
import type { VoucherParams } from '../vouchers/VoucherRouter';
import { END_OF_LIST, nameOptions, usePayroll } from './common';
import { canRemove, canWrite } from '../security/ui';

/* ------------------------------------------------------------- shared */

/** Voucher type keys (SPEC §4.4) — switch type while creating. */
const SWITCH_KEYS: Record<string, VoucherBase | 'other'> = {
  F4: 'Contra',
  F5: 'Payment',
  F6: 'Receipt',
  F7: 'Journal',
  F8: 'Sales',
  F9: 'Purchase',
  F10: 'other',
  'Alt+F5': 'Debit Note',
  'Alt+F6': 'Credit Note',
  'Alt+F7': 'Stock Journal',
  'Alt+F8': 'Delivery Note',
  'Alt+F9': 'Receipt Note',
  'Ctrl+F4': 'Payroll',
  'Ctrl+F5': 'Rejections Out',
  'Ctrl+F6': 'Rejections In',
  'Ctrl+F7': 'Physical Stock',
  'Ctrl+F8': 'Sales Order',
  'Ctrl+F9': 'Purchase Order',
};

interface Line {
  /** Pay head (payroll) or attendance type (attendance). */
  refId: string | null;
  value: number | null;
}
interface Block {
  employeeId: string | null;
  lines: Line[];
}
interface Draft {
  voucherTypeId: string;
  number: string;
  date: ISODate;
  narration: string;
  accountId: string | null;
  from?: ISODate;
  to?: ISODate;
  blocks: Block[];
}

const emptyLine = (): Line => ({ refId: null, value: null });

/** Blocks as entered (trailing empty employee and empty lines are added at render). */
function realBlocks(blocks: Block[]): Block[] {
  return blocks.filter((b) => b.employeeId).map((b) => ({ ...b, lines: b.lines.filter((l) => l.refId) }));
}

function existingVoucher(books: Books, params: VoucherParams): TallyRecord<'voucher'> | null {
  return params.voucherId ? (books.voucherById.get(params.voucherId) ?? null) : null;
}

function initialDraft(
  app: TallyApp,
  books: Books,
  params: VoucherParams,
  voucherTypeId: string,
  kind: 'payroll' | 'attendance',
): Draft {
  const existing = existingVoucher(books, params);
  const dup = params.duplicateOf ? books.voucherById.get(params.duplicateOf) : undefined;
  const src = existing ?? dup ?? null;
  if (src) {
    const d = src.data;
    const blocks: Block[] =
      kind === 'payroll'
        ? (d.payroll?.employees ?? []).map((e) => ({
            employeeId: e.employeeId,
            lines: e.lines.map((l) => ({ refId: l.payHeadId, value: l.amount })),
          }))
        : groupAttendance(d.attendance ?? []);
    return {
      voucherTypeId,
      number: existing ? d.number : '',
      date: existing ? d.date : (params.date ?? d.date),
      narration: d.narration ?? '',
      accountId: d.partyLedgerId ?? null,
      from: d.payroll?.from,
      to: d.payroll?.to,
      blocks,
    };
  }
  let date = params.date ?? app.date;
  if (date < books.booksFrom) date = books.booksFrom;
  return {
    voucherTypeId,
    number: '',
    date,
    narration: '',
    accountId: kind === 'payroll' ? defaultAccount(books) : null,
    blocks: [],
  };
}

function groupAttendance(lines: NonNullable<Voucher['attendance']>): Block[] {
  const out: Block[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.employeeId === l.employeeId)
      last.lines.push({ refId: l.attendanceTypeId, value: l.value });
    else out.push({ employeeId: l.employeeId, lines: [{ refId: l.attendanceTypeId, value: l.value }] });
  }
  return out;
}

/** "Salary Payable" when it exists, else none. */
function defaultAccount(books: Books): string | null {
  return books.ledgerByName('Salary Payable')?.id ?? null;
}

/** Ledgers a payroll voucher can be paid through: current liabilities, bank, cash. */
function accountOptions(books: Books): ListOption[] {
  const ids = new Set<string>();
  for (const name of [
    'Current Liabilities',
    'Bank Accounts',
    'Cash-in-Hand',
    'Bank OD A/c',
    'Loans (Liability)',
  ]) {
    const g = books.groupByName(name);
    if (g) for (const id of books.ledgersUnder(g.id)) ids.add(id);
  }
  return [...ids]
    .map((id) => ({ id, label: books.ledgers.get(id)?.data.name ?? '' }))
    .filter((o) => o.label)
    .sort((a, b) => a.label.localeCompare(b.label));
}

function baseClass(base: VoucherBase): string {
  return `t-vch--${base.toLowerCase().replace(/\s+/g, '-')}`;
}

/* ================================================================ screen */

export function PayrollVoucher({ params, voucherTypeId }: { params: VoucherParams; voucherTypeId: string }) {
  return <PayrollEntry params={params} voucherTypeId={voucherTypeId} kind="payroll" />;
}

export function AttendanceVoucher({
  params,
  voucherTypeId,
}: {
  params: VoucherParams;
  voucherTypeId: string;
}) {
  return <PayrollEntry params={params} voucherTypeId={voucherTypeId} kind="attendance" />;
}

function PayrollEntry({
  params,
  voucherTypeId,
  kind,
}: {
  params: VoucherParams;
  voucherTypeId: string;
  kind: 'payroll' | 'attendance';
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [existing] = useState(() => existingVoucher(books, params));
  const [draft, setDraft] = useState<Draft>(() => initialDraft(app, books, params, voucherTypeId, kind));
  const [dirty, setDirty] = useState(false);
  const alter = Boolean(existing);
  const vt = books.voucherTypes.get(voucherTypeId);
  const base: VoucherBase = kind === 'payroll' ? 'Payroll' : 'Attendance';
  useTitle(
    kind === 'payroll'
      ? alter
        ? 'Payroll Voucher Alteration'
        : 'Payroll Voucher Creation'
      : alter
        ? 'Attendance Voucher Alteration'
        : 'Attendance Voucher Creation',
  );

  if (params.voucherId && !existing) return <div className="t-missing">This voucher no longer exists.</div>;
  // A payroll voucher imported from Tally XML has only ledger entries: show it, keep it as it is.
  if (existing && kind === 'payroll' && !existing.data.payroll && existing.data.ledgerEntries.length) {
    return <ImportedPayroll voucher={existing} />;
  }

  const update = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
  };

  const accept = (): boolean | void => {
    const pay = getPayroll(app.store, books.companyId);
    const blocks = realBlocks(draft.blocks);
    const number = existing
      ? draft.number
      : vt?.data.numbering === 'automatic'
        ? books.nextVoucherNumber(voucherTypeId)
        : draft.number.trim();
    if (vt?.data.numbering === 'manual' && !number) {
      app.notify('Voucher number cannot be empty.', 'error');
      return false;
    }
    if (!blocks.length) {
      app.notify(
        kind === 'payroll'
          ? 'Enter at least one employee (or press Ctrl+F: Payroll Auto Fill).'
          : 'Enter at least one employee.',
        'error',
      );
      return false;
    }
    let data: Voucher;
    const common = {
      ...(existing?.data ?? {}),
      voucherTypeId,
      number,
      date: draft.date,
      narration: draft.narration.trim() || undefined,
      inventoryEntries: [],
      createdAt: existing?.data.createdAt ?? new Date().toISOString(),
      createdBy: existing?.data.createdBy ?? app.user.name,
      alteredAt: existing ? new Date().toISOString() : undefined,
    };
    if (kind === 'payroll') {
      const employees = blocks
        .map((b) => ({
          employeeId: b.employeeId!,
          lines: b.lines.filter((l) => l.value).map((l) => ({ payHeadId: l.refId!, amount: l.value ?? 0 })),
        }))
        .filter((e) => e.lines.length);
      if (!employees.length) {
        app.notify('Enter the pay head amounts.', 'error');
        return false;
      }
      const { entries, error } = payrollLedgerEntries(pay, employees, draft.accountId, newId);
      if (error) {
        app.notify(error, 'error');
        return false;
      }
      data = {
        ...common,
        mode: 'double-entry',
        partyLedgerId: draft.accountId,
        ledgerEntries: entries,
        payroll: { from: draft.from, to: draft.to, employees },
      };
    } else {
      const attendance = blocks.flatMap((b) =>
        b.lines
          .filter((l) => l.value)
          .map((l) => ({ employeeId: b.employeeId!, attendanceTypeId: l.refId!, value: l.value ?? 0 })),
      );
      if (!attendance.length) {
        app.notify('Enter the attendance values.', 'error');
        return false;
      }
      data = { ...common, mode: 'as-voucher', partyLedgerId: null, ledgerEntries: [], attendance };
    }
    const record: TallyRecord<'voucher'> = {
      id: existing?.id ?? newId(),
      companyId: books.companyId,
      kind: 'voucher',
      data,
      deleted: false,
      updatedAt: new Date().toISOString(),
    };
    if (!canWrite(app, [record])) return false; // security: Access Denied
    app.store.put(record);
    const label = `${vt?.data.name ?? base}${number ? ` No. ${number}` : ''}`;
    app.notify(`${label} ${alter ? 'altered' : 'saved'}.`, 'success');
    if (alter || params.duplicateOf) nav.pop();
    else nav.replace('voucher.entry', { voucherTypeId, date: draft.date });
    return true;
  };

  return (
    <div className={`t-vch t-pr-vch ${baseClass(base)}`} data-testid={`t-pr-vch-${kind}`}>
      <TForm onAccept={accept} dirty={dirty} className="t-vch-form" testId="t-pr-vch-form">
        <EntryBody
          kind={kind}
          draft={draft}
          update={update}
          existing={existing}
          dirty={dirty}
          voucherTypeId={voucherTypeId}
        />
      </TForm>
    </div>
  );
}

/* ================================================================== body */

function EntryBody({
  kind,
  draft,
  update,
  existing,
  dirty,
  voucherTypeId,
}: {
  kind: 'payroll' | 'attendance';
  draft: Draft;
  update: (fn: (d: Draft) => Draft) => void;
  existing: TallyRecord<'voucher'> | null;
  dirty: boolean;
  voucherTypeId: string;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const form = useForm();
  const alter = Boolean(existing);
  const vt = books.voucherTypes.get(voucherTypeId);
  const base: VoucherBase = kind === 'payroll' ? 'Payroll' : 'Attendance';

  const employeeOpts = useMemo(() => nameOptions(pay.sortedEmployees()), [pay]);
  const employeeOptsEnd = useMemo(() => withNone(employeeOpts, END_OF_LIST), [employeeOpts]);
  const refOpts = useMemo(
    () =>
      kind === 'payroll'
        ? nameOptions([...pay.payHeads.values()])
        : nameOptions([...pay.attendanceTypes.values()]),
    [kind, pay],
  );
  const refOptsEnd = useMemo(() => withNone(refOpts, END_OF_LIST), [refOpts]);
  const accountOpts = useMemo(() => accountOptions(books), [books]);
  const numberShown = existing
    ? draft.number
    : vt?.data.numbering === 'automatic'
      ? books.nextVoucherNumber(voucherTypeId)
      : draft.number;

  /* ------------------------------------------------------ edit helpers */
  const setEmployee = (bi: number, employeeId: string | null) =>
    update((d) => {
      const blocks = [...d.blocks];
      if (bi >= blocks.length) {
        if (!employeeId) return d;
        blocks.push({ employeeId, lines: kind === 'payroll' ? prefillPay(pay, books, employeeId, d) : [] });
      } else if (employeeId) blocks[bi] = { ...blocks[bi]!, employeeId };
      else blocks.splice(bi, 1);
      return { ...d, blocks };
    });
  const setLine = (bi: number, li: number, p: Partial<Line>) =>
    update((d) => {
      const blocks = [...d.blocks];
      const b = blocks[bi];
      if (!b) return d;
      const lines = [...b.lines];
      if (li >= lines.length) lines.push({ ...emptyLine(), ...p });
      else lines[li] = { ...lines[li]!, ...p };
      blocks[bi] = { ...b, lines };
      return { ...d, blocks };
    });

  const focusIn = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select();
      return true;
    }
    return false;
  };

  const removeLine = () => {
    const el = document.activeElement as HTMLElement | null;
    const row = el?.closest<HTMLElement>('[data-prrow]');
    if (!row) return false;
    const [bs, ls] = row.dataset.prrow!.split(':');
    const bi = Number(bs);
    if (bi >= draft.blocks.length) return true;
    if (ls === 'e') update((d) => ({ ...d, blocks: d.blocks.filter((_, k) => k !== bi) }));
    else {
      const li = Number(ls);
      if (li >= (draft.blocks[bi]?.lines.length ?? 0)) return true;
      update((d) => ({
        ...d,
        blocks: d.blocks.map((b, k) => (k === bi ? { ...b, lines: b.lines.filter((_, j) => j !== li) } : b)),
      }));
    }
    return true;
  };

  const changeVoucherDate = async () => {
    const d = await changeDate(app, draft.date);
    if (!d) return;
    if (d < books.booksFrom) {
      app.notify(`Date cannot be before the books beginning (${formatDate(books.booksFrom)}).`, 'error');
      return;
    }
    update((x) => ({ ...x, date: d }));
  };

  const autoFill = async () => {
    const prev = document.activeElement as HTMLElement | null;
    prev?.blur();
    if (kind === 'payroll') {
      const r = await app.openDialog<AutoFillResult>((close) => (
        <PayrollAutoFillDialog
          pay={pay}
          books={books}
          initial={{
            from: draft.from ?? startOfMonth(draft.date),
            to: draft.to ?? endOfMonth(draft.date),
            accountId: draft.accountId,
            target: null,
          }}
          onDone={(x) => close(x)}
        />
      ));
      if (r) {
        const filled = payrollStatutoryAutoFill(pay, books, {
          from: r.from,
          to: r.to,
          groupId: r.target?.startsWith('g:') ? r.target.slice(2) : null,
          employeeId: r.target?.startsWith('e:') ? r.target.slice(2) : null,
        });
        if (!filled.employees.length)
          app.notify('No employee in this selection has Salary Details for the period.', 'error');
        flushSync(() =>
          update((d) => ({
            ...d,
            from: r.from,
            to: r.to,
            accountId: r.accountId ?? d.accountId,
            blocks: filled.employees.map((e) => ({
              employeeId: e.employeeId,
              lines: e.lines.map((l) => ({ refId: l.payHeadId, value: l.amount })),
            })),
          })),
        );
        if (filled.employees.length)
          app.notify(`Payroll Auto Fill: ${filled.employees.length} employee(s).`, 'success');
        if (focusIn('[data-testid="t-vch-narration"]')) return;
      }
    } else {
      const r = await app.openDialog<AttendanceFillResult>((close) => (
        <AttendanceAutoFillDialog pay={pay} date={draft.date} onDone={(x) => close(x)} />
      ));
      if (r) {
        const emps = pay.employeesIn(r.groupId, startOfMonth(draft.date));
        flushSync(() =>
          update((d) => {
            const blocks = [...realBlocks(d.blocks)];
            for (const e of emps) {
              let b = blocks.find((x) => x.employeeId === e.id);
              if (!b) blocks.push((b = { employeeId: e.id, lines: [] }));
              const i = b.lines.findIndex((l) => l.refId === r.typeId);
              if (i >= 0) b.lines[i] = { refId: r.typeId, value: r.value };
              else b.lines.push({ refId: r.typeId, value: r.value });
            }
            return { ...d, blocks };
          }),
        );
        app.notify(`Attendance Auto Fill: ${emps.length} employee(s).`, 'success');
        if (focusIn('[data-testid="t-vch-narration"]')) return;
      }
    }
    prev?.focus();
  };

  const confirmLeave = async (q: string) => !dirty || (await app.confirm(q, { defaultYes: false }));

  const switchType = async (target: VoucherBase | 'other') => {
    if (alter) {
      app.notify('The voucher type cannot be changed while altering a voucher.');
      return;
    }
    if (target === 'other') {
      if (await confirmLeave('Quit this voucher?'))
        nav.replace('voucher.other', { date: draft.date, current: voucherTypeId });
      return;
    }
    if (target === base) return;
    const t = [...books.voucherTypes.values()]
      .filter((x) => x.data.base === target && x.data.isActive)
      .sort((a, b) => (a.data.name === target ? -1 : b.data.name === target ? 1 : 0))[0];
    if (!t) {
      app.notify(`No active ${target} voucher type. Activate it in Voucher Type alteration.`, 'error');
      return;
    }
    if (await confirmLeave('Quit this voucher?'))
      nav.replace('voucher.entry', { voucherTypeId: t.id, date: draft.date });
  };

  const deleteVoucher = async () => {
    if (!existing) return;
    if (!canRemove(app, existing)) return; // security: Access Denied
    if (!(await app.confirm('Delete?', { defaultYes: false }))) return;
    app.store.remove(existing.id);
    app.notify(`${vt?.data.name ?? base} No. ${existing.data.number} deleted.`, 'success');
    nav.pop();
  };
  const cancelVoucher = async () => {
    if (!existing) return;
    if (existing.data.isCancelled) {
      app.notify('This voucher is already cancelled.');
      return;
    }
    if (!canRemove(app, existing, true)) return; // security: Access Denied
    if (!(await app.confirm('Cancel this voucher?', { defaultYes: false }))) return;
    app.store.put({
      ...existing,
      data: { ...existing.data, isCancelled: true, alteredAt: new Date().toISOString() },
    });
    app.notify(`${vt?.data.name ?? base} No. ${existing.data.number} cancelled.`, 'success');
    nav.pop();
  };
  const neighbour = async (delta: 1 | -1) => {
    if (!existing) return;
    const list = books.vouchers.filter((v) => books.baseOf(v) === base);
    const next = list[list.findIndex((v) => v.id === existing.id) + delta];
    if (!next) {
      app.notify(delta > 0 ? 'This is the last voucher.' : 'This is the first voucher.');
      return;
    }
    if (await confirmLeave('Quit this voucher?')) nav.replace('voucher.entry', { voucherId: next.id });
  };
  const alterMaster = () => {
    const host = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-vmaster]');
    const [k, id] = (host?.dataset.vmaster ?? '').split(':');
    if (!k || !id) return false;
    nav.push(`${k}.alter`, { id });
    return true;
  };

  useKeys((k) => {
    const target = SWITCH_KEYS[k.combo];
    if (target) {
      void switchType(target);
      return true;
    }
    switch (k.combo) {
      case 'F2':
        void changeVoucherDate();
        return true;
      case 'Ctrl+F':
        void autoFill();
        return true;
      case 'Ctrl+D':
        return removeLine();
      case 'Ctrl+Enter':
        return alterMaster();
      case 'Alt+D':
        if (alter) void deleteVoucher();
        return alter;
      case 'Alt+X':
        if (alter) void cancelVoucher();
        return alter;
      case 'PageUp':
      case 'PageDown':
        if (!alter) return false;
        void neighbour(k.combo === 'PageDown' ? 1 : -1);
        return true;
    }
    return false;
  });

  const sw = (key: string, label: string, b: VoucherBase): ButtonDef => ({
    key,
    label,
    disabled: alter || base === b,
  });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    sw('F4', 'Contra', 'Contra'),
    sw('F5', 'Payment', 'Payment'),
    sw('F6', 'Receipt', 'Receipt'),
    sw('F7', 'Journal', 'Journal'),
    sw('F8', 'Sales', 'Sales'),
    sw('F9', 'Purchase', 'Purchase'),
    { key: 'F10', label: 'Other Vouchers', disabled: alter },
    { key: '-', label: '' },
    { key: 'Ctrl+F', label: kind === 'payroll' ? 'Payroll Auto Fill' : 'Attendance Auto Fill' },
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: '-', label: '' },
    ...(alter
      ? [
          { key: 'Alt+D', label: 'Delete' },
          { key: 'Alt+X', label: 'Cancel Vch' },
          { key: 'PageUp', label: 'Previous Vch' },
          { key: 'PageDown', label: 'Next Vch' },
        ]
      : []),
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Esc', label: 'Quit' },
  ]);

  /* --------------------------------------------------------------- render */
  const blocks: Block[] = [...draft.blocks, { employeeId: null, lines: [] }];
  const totals = useMemo(() => {
    if (kind !== 'payroll') return null;
    const perEmp = draft.blocks.map((b) =>
      payTotals(
        b.lines.filter((l) => l.refId).map((l) => ({ payHeadId: l.refId!, amount: l.value ?? 0 })),
        pay.payHeads,
      ),
    );
    return {
      perEmp,
      earnings: perEmp.reduce((s, t) => s + t.earnings, 0),
      deductions: perEmp.reduce((s, t) => s + t.deductions, 0),
      net: perEmp.reduce((s, t) => s + t.net, 0),
    };
  }, [kind, draft.blocks, pay]);
  const attTotal =
    kind === 'attendance'
      ? draft.blocks.reduce((s, b) => s + b.lines.reduce((x, l) => x + (l.value ?? 0), 0), 0)
      : 0;

  const typeLabel = (refId: string | null) => {
    if (!refId) return '';
    if (kind === 'payroll') {
      const e = payHeadEffect(pay.payHeads.get(refId)?.data);
      return e === 'earning'
        ? 'Earnings'
        : e === 'deduction'
          ? 'Deductions'
          : e === 'employer'
            ? "Employer's"
            : 'Not in net';
    }
    return attendanceUnit(pay.attendanceTypes.get(refId)?.data);
  };

  return (
    <div className="t-vch-body t-pr-vch-body" data-testid="t-pr-vch-body">
      <div className="t-vch-head">
        <span className="t-vch-type" data-testid="t-vch-type">
          {vt?.data.name ?? base}
        </span>
        {vt?.data.numbering !== 'none' ? (
          <span className="t-vch-no">
            <span className="t-vch-no-label">No.</span>
            <b className="t-vch-no-value" data-testid="t-vch-number">
              {numberShown}
            </b>
          </span>
        ) : null}
        <span className="t-vch-flags">
          {existing?.data.isCancelled ? <span className="t-vch-flag is-cancelled">Cancelled</span> : null}
        </span>
        {kind === 'payroll' && draft.from && draft.to ? (
          <span className="t-pr-vch-period" data-testid="t-pr-vch-period">
            Period: {formatDate(draft.from)} to {formatDate(draft.to)}
          </span>
        ) : null}
        <button
          type="button"
          className="t-vch-date"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void changeVoucherDate()}
          title="Change date (F2)"
          data-testid="t-vch-date"
        >
          <b>{formatDate(draft.date)}</b>
          <span>{weekday(draft.date)}</span>
        </button>
      </div>
      {kind === 'payroll' ? (
        <div className="t-vch-top">
          <div className="t-vch-field">
            <span className="t-vch-lbl">Account</span>
            <span className="t-vch-colon">:</span>
            <span
              className="t-vch-val"
              data-vmaster={draft.accountId ? `ledger:${draft.accountId}` : undefined}
            >
              <SelectInput
                bare
                label="Account"
                title="List of Ledger Accounts"
                options={accountOpts}
                value={draft.accountId}
                displayValue={draft.accountId ? (books.ledgers.get(draft.accountId)?.data.name ?? '') : ''}
                onChange={(v) => update((d) => ({ ...d, accountId: v }))}
                required="Select the Account"
                onCreate={(typed) =>
                  openMasterCreateDialog(app, 'ledger', typed || 'Salary Payable', {
                    groupId: books.groupByName('Current Liabilities')?.id,
                  })
                }
                testId="t-pr-vch-account"
              />
            </span>
          </div>
          <div className="t-vch-field t-vch-curbal">
            <span className="t-vch-lbl">Current balance</span>
            <span className="t-vch-colon">:</span>
            <span className="t-vch-val">
              {draft.accountId ? formatDrCr(books.ledgerBalance(draft.accountId, draft.date)) : ''}
            </span>
          </div>
        </div>
      ) : null}
      {existing?.data.isCancelled ? (
        <div className="t-vch-cancelled">This voucher is cancelled. It does not affect the books.</div>
      ) : null}
      <div className="t-vch-grid t-pr-vgrid" data-testid="t-pr-vch-grid">
        <div className="t-vch-row t-vch-caps t-pr-vrow">
          <span className="t-vch-cap">
            {kind === 'payroll' ? 'Name of Employee / Pay Head' : 'Name of Employee / Attendance Type'}
          </span>
          <span className="t-vch-cap">{kind === 'payroll' ? 'Type' : ''}</span>
          <span className="t-vch-cap is-num">{kind === 'payroll' ? 'Amount' : 'Value'}</span>
          <span className="t-vch-cap is-num">{kind === 'payroll' ? 'Net Pay' : 'Unit'}</span>
        </div>
        {blocks.map((b, bi) => {
          const isLastBlock = bi === blocks.length - 1;
          const lines = b.employeeId ? [...b.lines, emptyLine()] : [];
          const t = totals?.perEmp[bi];
          return (
            <div key={`b${bi}`} className="t-pr-vblock" data-testid={`t-pr-block-${bi}`}>
              <div className="t-vch-row t-pr-vrow" data-prrow={`${bi}:e`}>
                <span
                  className="t-vch-cell t-pr-vemp"
                  data-vmaster={b.employeeId ? `employee:${b.employeeId}` : undefined}
                >
                  <SelectInput
                    bare
                    label="Employee"
                    title="List of Employees"
                    options={isLastBlock ? employeeOptsEnd : employeeOpts}
                    value={b.employeeId}
                    emptyLabel={isLastBlock ? END_OF_LIST : undefined}
                    onChange={(v) => setEmployee(bi, v)}
                    afterPick={(v) => {
                      if (v === null && isLastBlock) {
                        // ♦ End of List → Narration (then Accept ?).
                        queueMicrotask(() => {
                          if (!focusIn('[data-testid="t-vch-narration"]')) form?.accept(true);
                        });
                        return false;
                      }
                    }}
                    onCreate={(typed) => openMasterCreateDialog(app, 'employee', typed)}
                    testId={`t-pr-emp-${bi}`}
                  />
                </span>
                <span className="t-vch-cell t-pr-muted">
                  {b.employeeId ? (pay.employees.get(b.employeeId)?.data.designation ?? '') : ''}
                </span>
                <span className="t-vch-cell" />
                <span className="t-vch-cell is-num t-pr-vnet" data-testid={`t-pr-emp-net-${bi}`}>
                  {kind === 'payroll' && t && b.employeeId ? formatAmount(t.net) : ''}
                </span>
              </div>
              {lines.map((l, li) => {
                const isLastLine = li === lines.length - 1;
                const unit = kind === 'attendance' ? typeLabel(l.refId) : '';
                return (
                  <div key={`l${li}`} className="t-vch-row t-pr-vrow t-pr-vline" data-prrow={`${bi}:${li}`}>
                    <span
                      className="t-vch-cell t-pr-vref"
                      data-vmaster={
                        l.refId
                          ? `${kind === 'payroll' ? 'payHead' : 'attendanceType'}:${l.refId}`
                          : undefined
                      }
                    >
                      <SelectInput
                        bare
                        label={kind === 'payroll' ? 'Pay Head' : 'Attendance Type'}
                        title={
                          kind === 'payroll' ? 'List of Pay Heads' : 'List of Attendance/Production Types'
                        }
                        options={isLastLine ? refOptsEnd : refOpts}
                        value={l.refId}
                        emptyLabel={isLastLine ? END_OF_LIST : undefined}
                        onChange={(v) => {
                          if (v)
                            setLine(bi, li, {
                              refId: v,
                              value:
                                l.value ??
                                (kind === 'payroll'
                                  ? suggestAmount(pay, books, b.employeeId!, v, draft)
                                  : null),
                            });
                          else if (!isLastLine)
                            update((d) => ({
                              ...d,
                              blocks: d.blocks.map((x, k) =>
                                k === bi ? { ...x, lines: x.lines.filter((_, j) => j !== li) } : x,
                              ),
                            }));
                        }}
                        onCreate={(typed) =>
                          openMasterCreateDialog(
                            app,
                            kind === 'payroll' ? 'payHead' : 'attendanceType',
                            typed,
                          )
                        }
                        testId={`t-pr-ref-${bi}-${li}`}
                      />
                    </span>
                    <span className="t-vch-cell t-pr-muted">
                      {kind === 'payroll' ? typeLabel(l.refId) : ''}
                    </span>
                    <span className="t-vch-cell is-num">
                      {kind === 'payroll' ? (
                        <AmountInput
                          bare
                          label="Amount"
                          value={l.refId ? l.value : null}
                          onChange={(v) => setLine(bi, li, { value: v })}
                          skip={!l.refId}
                          disabled={!l.refId}
                          testId={`t-pr-amt-${bi}-${li}`}
                        />
                      ) : (
                        <NumberInput
                          bare
                          label="Value"
                          value={l.refId ? l.value : null}
                          onChange={(v) => setLine(bi, li, { value: v })}
                          decimals={2}
                          min={0}
                          skip={!l.refId}
                          disabled={!l.refId}
                          testId={`t-pr-val-${bi}-${li}`}
                        />
                      )}
                    </span>
                    <span className="t-vch-cell is-num t-pr-muted">{unit}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="t-vch-row t-vch-foot t-pr-vrow">
        <span className="t-vch-narr t-pr-vnarr" data-vnarr>
          <span className="t-vch-narr-lbl">Narration:</span>
          <textarea
            data-tfield="vch-narration"
            data-testid="t-vch-narration"
            className="t-input t-vch-narr-input"
            value={draft.narration}
            rows={1}
            spellCheck={false}
            aria-label="Narration"
            onChange={(e) => {
              const v = e.target.value;
              update((d) => ({ ...d, narration: v }));
            }}
          />
        </span>
        {kind === 'payroll' && totals ? (
          <span className="t-pr-vtotals" data-testid="t-pr-vch-totals">
            <span>
              Earnings <b>{formatAmount(totals.earnings)}</b>
            </span>
            <span>
              Deductions <b>{formatAmount(totals.deductions)}</b>
            </span>
            <span className="t-vch-total is-num" data-testid="t-vch-total">
              {formatAmount(totals.net)}
            </span>
          </span>
        ) : (
          <span className="t-pr-vtotals">
            <span className="t-vch-total is-num" data-testid="t-vch-total">
              {formatAmount(attTotal)}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

/** Pay of one employee for the voucher's period from his Salary Details (prefilled when he is picked). */
function prefillPay(pay: Payroll, books: Books, employeeId: string, d: Draft): Line[] {
  const from = d.from ?? startOfMonth(d.date);
  const to = d.to ?? endOfMonth(d.date);
  const filled = payrollStatutoryAutoFill(pay, books, { from, to, employeeId });
  return (filled.employees[0]?.lines ?? []).map((l) => ({ refId: l.payHeadId, value: l.amount }));
}

/** Default amount of a pay head picked by hand: its computed value from the employee's Salary Details. */
function suggestAmount(
  pay: Payroll,
  books: Books,
  employeeId: string,
  payHeadId: string,
  d: Draft,
): number | null {
  const from = d.from ?? startOfMonth(d.date);
  const to = d.to ?? endOfMonth(d.date);
  const eff = pay.structureFor(employeeId, to);
  if (!eff || !eff.structure.lines.some((l) => l.payHeadId === payHeadId)) return null;
  // Same as Payroll Auto Fill for this employee (statutory heads included).
  const filled = payrollStatutoryAutoFill(pay, books, { from, to, employeeId });
  return filled.employees[0]?.lines.find((l) => l.payHeadId === payHeadId)?.amount ?? null;
}

/* ============================================================ auto fill */

interface AutoFillResult {
  from: ISODate;
  to: ISODate;
  accountId: string | null;
  /** 'g:<groupId>' | 'e:<employeeId>' | null (all). */
  target: string | null;
}

function PayrollAutoFillDialog({
  pay,
  books,
  initial,
  onDone,
}: {
  pay: Payroll;
  books: Books;
  initial: AutoFillResult;
  onDone: (r: AutoFillResult | undefined) => void;
}) {
  const app = useTally();
  const [v, setV] = useState(initial);
  const targets = useMemo<ListOption[]>(() => {
    const groups = nameOptions([...pay.groups.values()]).map((o) => ({
      ...o,
      id: `g:${o.id}`,
      sub: 'Group',
    }));
    const emps = nameOptions(pay.sortedEmployees()).map((o) => ({ ...o, id: `e:${o.id}` }));
    return [{ id: '__none__', label: '♦ All Items', special: true }, ...groups, ...emps];
  }, [pay]);
  const accounts = useMemo(() => accountOptions(books), [books]);
  return (
    <DialogFrame
      title="Employee Filters"
      width={460}
      className="t-pr-autofill"
      onClose={() => onDone(undefined)}
    >
      <TForm
        onAccept={() => {
          if (v.to < v.from) {
            app.notify('The period ends before it starts.', 'error');
            return false;
          }
          onDone(v);
        }}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-pr-autofill"
      >
        <FieldRow label="Process for" labelWidth="10em">
          <b>Salary</b>
        </FieldRow>
        <DateInput
          label="From"
          value={v.from}
          onChange={(x) => setV((s) => ({ ...s, from: x }))}
          labelWidth="10em"
          testId="t-pr-af-from"
        />
        <DateInput
          label="To"
          value={v.to}
          onChange={(x) => setV((s) => ({ ...s, to: x }))}
          min={v.from}
          labelWidth="10em"
          testId="t-pr-af-to"
        />
        <SelectInput
          label="Employee/Group"
          title="List of Employees / Groups"
          options={targets}
          value={v.target}
          emptyLabel="♦ All Items"
          onChange={(x) => setV((s) => ({ ...s, target: x }))}
          labelWidth="10em"
          testId="t-pr-af-target"
        />
        <SelectInput
          label="Payroll ledger"
          title="List of Ledger Accounts"
          options={accounts}
          value={v.accountId}
          displayValue={v.accountId ? (books.ledgers.get(v.accountId)?.data.name ?? '') : ''}
          onChange={(x) => setV((s) => ({ ...s, accountId: x }))}
          onCreate={async (typed) => {
            const id = await openMasterCreateDialog(app, 'ledger', typed || 'Salary Payable', {
              groupId: books.groupByName('Current Liabilities')?.id,
            });
            return id;
          }}
          required="Select the payroll ledger"
          labelWidth="10em"
          testId="t-pr-af-account"
        />
      </TForm>
    </DialogFrame>
  );
}

interface AttendanceFillResult {
  typeId: string;
  groupId: string | null;
  value: number;
}

function AttendanceAutoFillDialog({
  pay,
  date,
  onDone,
}: {
  pay: Payroll;
  date: ISODate;
  onDone: (r: AttendanceFillResult | undefined) => void;
}) {
  const app = useTally();
  const types = useMemo(() => nameOptions([...pay.attendanceTypes.values()]), [pay]);
  const groups = useMemo(() => withNone(nameOptions([...pay.groups.values()]), '♦ All Items'), [pay]);
  const days = Number(endOfMonth(date).slice(8));
  const [typeId, setTypeId] = useState<string | null>(types[0]?.id ?? null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [value, setValue] = useState<number | null>(days);
  return (
    <DialogFrame
      title="Attendance Auto Fill"
      width={440}
      className="t-pr-autofill"
      onClose={() => onDone(undefined)}
    >
      <TForm
        onAccept={() => {
          if (!typeId) {
            app.notify('Select the attendance type.', 'error');
            return false;
          }
          onDone({ typeId, groupId, value: value ?? 0 });
        }}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-pr-att-autofill"
      >
        <SelectInput
          label="Attendance/Production type"
          title="List of Attendance/Production Types"
          options={types}
          value={typeId}
          onChange={setTypeId}
          required
          onCreate={(typed) => openMasterCreateDialog(app, 'attendanceType', typed)}
          labelWidth="13em"
          testId="t-pr-aaf-type"
        />
        <SelectInput
          label="Employee group"
          title="List of Employee Groups"
          options={groups}
          value={groupId}
          emptyLabel="♦ All Items"
          onChange={setGroupId}
          labelWidth="13em"
          testId="t-pr-aaf-group"
        />
        <NumberInput
          label="Value"
          value={value}
          onChange={setValue}
          decimals={2}
          min={0}
          labelWidth="13em"
          testId="t-pr-aaf-value"
        />
      </TForm>
    </DialogFrame>
  );
}

/* ====================================================== imported payroll */

/** Payroll voucher from a Tally XML file without our employee breakdown: shown read-only (Alt+D deletes). */
function ImportedPayroll({ voucher }: { voucher: TallyRecord<'voucher'> }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  useButtons([
    { key: 'F2', label: 'Date', disabled: true },
    { key: 'Alt+D', label: 'Delete' },
    { key: 'Esc', label: 'Quit' },
  ]);
  useKeys((k) => {
    if (k.combo === 'Alt+D') {
      if (!canRemove(app, voucher)) return true; // security: Access Denied
      void app.confirm('Delete?', { defaultYes: false }).then((yes) => {
        if (!yes) return;
        app.store.remove(voucher.id);
        app.notify('Voucher deleted.', 'success');
        nav.pop();
      });
      return true;
    }
    return false;
  });
  return (
    <div className="t-vch t-pr-vch t-vch--payroll" data-testid="t-pr-vch-imported">
      <div className="t-vch-body">
        <div className="t-vch-head">
          <span className="t-vch-type">{books.voucherTypeName(voucher) || 'Payroll'}</span>
          <span className="t-vch-no">
            <span className="t-vch-no-label">No.</span>
            <b className="t-vch-no-value">{voucher.data.number}</b>
          </span>
          <span className="t-vch-date">
            <b>{formatDate(voucher.data.date)}</b>
            <span>{weekday(voucher.data.date)}</span>
          </span>
        </div>
        <div className="t-pr-note">
          This payroll voucher came from a Tally XML file without the employee-wise details. Its ledger
          entries are kept as they are.
        </div>
        <div className="t-vch-grid">
          {voucher.data.ledgerEntries.map((e) => (
            <div key={e.id} className="t-vch-row t-pr-vrow">
              <span className="t-vch-cell">
                <b>{books.ledgers.get(e.ledgerId)?.data.name ?? ''}</b>
              </span>
              <span />
              <span className="t-vch-cell is-num">{formatDrCr(e.amount)}</span>
              <span />
            </div>
          ))}
        </div>
        {voucher.data.narration ? <div className="t-pr-note">Narration: {voucher.data.narration}</div> : null}
      </div>
    </div>
  );
}
