'use client';

/**
 * Statutory payment / adjustment sub-screens (SPEC §4.5 Ctrl+F Autofill, Alt+J Stat Adjustment):
 *
 *   openStat(app, books, 'payment', draft)      Payment voucher, Ctrl+F → "Stat Payment":
 *                                               Tax Type (registered providers), period, type of payment,
 *                                               challan details → the pending liability lines
 *   openStat(app, books, 'adjustment', draft)   Journal, Alt+J → "Stat Adjustment": Tax Type, type of
 *                                               adjustment, period → the adjustment lines
 *   applyStat(books, draft, result)             puts the lines and the stat details on the voucher draft
 *   openChallanDetails(app, voucherId)          challan details of a saved stat payment (Challan Reconciliation)
 *
 * Providers live in lib/tally/engine/stat-payment.ts (GST: lib/tally/engine/gst-filing.ts).
 */
import { useMemo, useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { statTax, statTaxes, type StatLine } from '@/lib/tally/engine/stat-payment';
import {
  addMonths,
  endOfMonth,
  formatAmount,
  formatDate,
  formatPeriod,
  round2,
  startOfMonth,
} from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, VoucherStat } from '@/lib/tally/types';
import { useBooks, useTally, type TallyApp } from '../../core/app';
import { DialogFrame } from '../../ui/Dialog';
import { DateInput, FormSection, SelectInput, TextInput, TForm } from '../../ui/Form';
import {
  isCashOrBank,
  withTrailingLine,
  type LineDraft,
  type Side,
  type VoucherDraft,
} from '../vouchers/accounting/logic';

export type StatKind = VoucherStat['kind'];

export interface StatResult {
  stat: VoucherStat;
  lines: StatLine[];
  narration: string;
}

const LW = 170;

/** Previous month of a date (the usual period of a payment made this month). */
function previousMonth(date: ISODate): { from: ISODate; to: ISODate } {
  const from = startOfMonth(addMonths(startOfMonth(date), -1));
  return { from, to: endOfMonth(from) };
}

function cleanChallan(c: Record<string, string>): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(c)) if (v && v.trim()) out[k] = v.trim();
  return Object.keys(out).length ? out : undefined;
}

function ChallanFields({
  taxType,
  values,
  onChange,
  reference,
}: {
  taxType: string | null;
  values: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  reference: ISODate;
}) {
  const fields = (taxType ? statTax(taxType)?.challanFields : undefined) ?? DEFAULT_CHALLAN;
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  return (
    <>
      {fields.map((f) =>
        f.type === 'date' ? (
          <DateInput
            key={f.key}
            label={f.label}
            labelWidth={LW}
            value={values[f.key] || null}
            onChange={(v) => set(f.key, v)}
            reference={reference}
            required={false}
            testId={`t-stat-ch-${f.key}`}
          />
        ) : (
          <TextInput
            key={f.key}
            label={f.label}
            labelWidth={LW}
            value={values[f.key] ?? ''}
            onChange={(v) => set(f.key, v)}
            maxLength={40}
            testId={`t-stat-ch-${f.key}`}
          />
        ),
      )}
    </>
  );
}

/** Challan fields when the provider has none of its own. */
const DEFAULT_CHALLAN = [
  { key: 'challanNo', label: 'Challan No.' },
  { key: 'challanDate', label: 'Challan Date', type: 'date' as const },
  { key: 'bank', label: 'Bank Name' },
];

function StatDialog({
  kind,
  date,
  voucherId,
  initial,
  onDone,
}: {
  kind: StatKind;
  date: ISODate;
  voucherId?: string;
  initial?: VoucherStat;
  onDone: (r: StatResult | undefined) => void;
}) {
  const app = useTally();
  const books = useBooks();
  const providers = useMemo(
    () => statTaxes().filter((p) => (kind === 'payment' ? p.pendingPayment : p.adjustmentLines)),
    [kind],
  );
  const start = initial && initial.kind === kind ? initial : undefined;
  const [taxType, setTaxType] = useState<string | null>(
    start && providers.some((p) => p.id === start.taxType) ? start.taxType : (providers[0]?.id ?? null),
  );
  const period = start ? { from: start.from, to: start.to } : previousMonth(date);
  const [from, setFrom] = useState<ISODate>(period.from);
  const [to, setTo] = useState<ISODate>(period.to);
  const provider = taxType ? statTax(taxType) : undefined;
  const options = useMemo(
    () =>
      kind === 'adjustment' && provider?.adjustmentOptions === false
        ? []
        : (provider?.options?.(books, books.companyId) ?? []),
    [kind, provider, books],
  );
  const adjustments = useMemo(
    () => (kind === 'adjustment' ? (provider?.adjustments?.(books, books.companyId) ?? []) : []),
    [kind, provider, books],
  );
  const [optionPick, setOption] = useState<string | null>(start?.option ?? null);
  const [adjustmentPick, setAdjustment] = useState<string | null>(start?.adjustment ?? null);
  const option = options.some((o) => o.value === optionPick) ? optionPick : (options[0]?.value ?? null);
  const adjustment = adjustments.some((o) => o.value === adjustmentPick)
    ? adjustmentPick
    : (adjustments[0]?.value ?? null);
  const [challan, setChallan] = useState<Record<string, string>>(start?.challan ?? {});

  const accept = () => {
    if (!provider) {
      app.notify('Select the Tax Type.', 'error');
      return false;
    }
    if (to < from) {
      app.notify('The period ends before it begins.', 'error');
      return false;
    }
    const ctx = {
      books,
      companyId: books.companyId,
      date,
      from,
      to,
      option: option ?? undefined,
      voucherId,
    };
    let lines: StatLine[];
    try {
      lines =
        kind === 'payment'
          ? (provider.pendingPayment?.(ctx) ?? [])
          : (provider.adjustmentLines?.({ ...ctx, adjustment: adjustment ?? '' }) ?? []);
    } catch (e) {
      app.notify(e instanceof Error ? e.message : String(e), 'error');
      return false;
    }
    if (!lines.length) {
      app.notify(
        kind === 'payment'
          ? `No ${provider.label} is pending for payment for ${formatPeriod(from, to)}.`
          : `Nothing to adjust for ${provider.label} for ${formatPeriod(from, to)}.`,
        'info',
      );
      return false;
    }
    const optLabel = options.find((o) => o.value === option)?.label;
    const adjLabel = adjustments.find((o) => o.value === adjustment)?.label;
    const stat: VoucherStat = { taxType: provider.id, kind, from, to };
    if (option) stat.option = option;
    if (kind === 'adjustment' && adjustment) stat.adjustment = adjustment;
    const c = kind === 'payment' ? cleanChallan(challan) : undefined;
    if (c) stat.challan = c;
    const what =
      kind === 'payment'
        ? `${provider.label}${optLabel && option !== 'tax' ? ` ${optLabel}` : ''} paid`
        : `${provider.label} ${adjLabel ?? 'adjustment'}`;
    onDone({
      stat,
      lines,
      narration: `Being ${what} for the period ${formatDate(from)} to ${formatDate(to)}${
        c?.cpin ? ` (CPIN ${c.cpin})` : c?.challanNo ? ` (Challan No. ${c.challanNo})` : ''
      }.`,
    });
  };

  return (
    <DialogFrame
      title={kind === 'payment' ? 'Stat Payment' : 'Stat Adjustment'}
      width={500}
      onClose={() => onDone(undefined)}
    >
      <TForm onAccept={accept} onQuit={() => onDone(undefined)} confirmAccept={false} testId="t-stat-form">
        <SelectInput
          label="Tax Type"
          labelWidth={LW}
          title="List of Tax Types"
          options={providers.map((p) => ({ id: p.id, label: p.label }))}
          value={taxType}
          onChange={setTaxType}
          required
          testId="t-stat-tax"
        />
        {kind === 'adjustment' && adjustments.length ? (
          <SelectInput
            label="Type of Adjustment"
            labelWidth={LW}
            title="Types of Adjustment"
            options={adjustments.map((o) => ({ id: o.value, label: o.label }))}
            value={adjustment}
            onChange={setAdjustment}
            required
            testId="t-stat-adj"
          />
        ) : null}
        <DateInput
          label="Period From"
          labelWidth={LW}
          value={from}
          onChange={setFrom}
          reference={period.from}
          testId="t-stat-from"
        />
        <DateInput
          label="To"
          labelWidth={LW}
          value={to}
          onChange={setTo}
          reference={period.to}
          min={from}
          testId="t-stat-to"
        />
        {options.length ? (
          <SelectInput
            label={provider?.optionsLabel ?? (kind === 'payment' ? 'Type of Payment' : 'Details')}
            labelWidth={LW}
            title={provider?.optionsLabel ?? 'Type of Payment'}
            options={options.map((o) => ({ id: o.value, label: o.label }))}
            value={option}
            onChange={setOption}
            required
            testId="t-stat-option"
          />
        ) : null}
        {kind === 'payment' ? (
          <FormSection title="Challan Details">
            <ChallanFields taxType={taxType} values={challan} onChange={setChallan} reference={date} />
          </FormSection>
        ) : null}
      </TForm>
    </DialogFrame>
  );
}

/**
 * Ctrl+F (Payment) / Alt+J (Journal): the Stat Payment / Stat Adjustment sub-screen.
 * Resolves with the lines to put on the voucher, or undefined (Esc, wrong voucher, no provider).
 */
export async function openStat(
  app: TallyApp,
  books: Books,
  kind: StatKind,
  draft: Pick<VoucherDraft, 'base' | 'date' | 'stat'>,
  voucherId?: string,
): Promise<StatResult | undefined> {
  if (kind === 'payment' && draft.base !== 'Payment') {
    app.notify('Autofill (Ctrl+F): Stat Payment is used in Payment vouchers.');
    return undefined;
  }
  if (kind === 'adjustment' && draft.base !== 'Journal') {
    app.notify('Stat Adjustment (Alt+J) is used in Journal vouchers.');
    return undefined;
  }
  const available = statTaxes().filter((p) => (kind === 'payment' ? p.pendingPayment : p.adjustmentLines));
  if (!available.length) {
    app.notify('No statutory tax is set up for this company.', 'info');
    return undefined;
  }
  // Altering a stat voucher: start from its saved details.
  const initial = draft.stat ?? (voucherId ? books.voucherById.get(voucherId)?.data.stat : undefined);
  return app.openDialog<StatResult>((close) => (
    <StatDialog
      kind={kind}
      date={draft.date}
      voucherId={voucherId}
      initial={initial}
      onDone={(r) => close(r)}
    />
  ));
}

/**
 * The voucher draft with the stat lines (+Dr / −Cr) and details. A single-entry Payment keeps its
 * Account (cash / bank) and takes the lines as particulars; when a line is a credit the voucher
 * becomes double entry with the account credited for the net amount.
 */
export function applyStat(books: Books, draft: VoucherDraft, r: StatResult): VoucherDraft {
  const next: VoucherDraft = { ...draft, stat: r.stat };
  if (!draft.narration.trim() && r.narration) next.narration = r.narration;
  const sideOf = (l: StatLine): Side | null =>
    l.amount > 0
      ? 'Dr'
      : l.amount < 0
        ? 'Cr'
        : l.meta?.side === 'Dr' || l.meta?.side === 'Cr'
          ? (l.meta.side as Side)
          : null;
  const line = (l: StatLine, side: Side | null): LineDraft => ({
    key: newId(),
    ledgerId: l.ledgerId,
    side,
    amount: l.amount ? round2(Math.abs(l.amount)) : null,
    auto: false,
  });
  if (draft.mode === 'single-entry' && r.lines.every((l) => l.amount >= 0)) {
    next.lines = withTrailingLine(r.lines.map((l) => line(l, null)));
    return next;
  }
  const lines = r.lines.map((l) => line(l, sideOf(l)));
  const net = round2(r.lines.reduce((s, l) => s + l.amount, 0));
  // The cash / bank account pays (or receives) the net amount.
  const account =
    draft.mode === 'single-entry'
      ? draft.partyId
      : draft.lines.find((l) => l.ledgerId && isCashOrBank(books, l.ledgerId))?.ledgerId;
  if (account && Math.abs(net) > 0.005 && !r.lines.some((l) => l.ledgerId === account))
    lines.push({
      key: newId(),
      ledgerId: account,
      side: net > 0 ? 'Cr' : 'Dr',
      amount: Math.abs(net),
      auto: false,
    });
  if (draft.mode === 'single-entry') {
    next.mode = 'double-entry';
    next.partyId = null;
    next.partyBank = undefined;
  }
  next.lines = withTrailingLine(lines);
  return next;
}

/* --------------------------------------------------------- challan details */

function ChallanDialog({ voucherId, onDone }: { voucherId: string; onDone: (saved: boolean) => void }) {
  const app = useTally();
  const books = useBooks();
  const rec = app.store.get<'voucher'>(voucherId);
  const stat = rec?.data.stat;
  const [values, setValues] = useState<Record<string, string>>(stat?.challan ?? {});
  if (!rec || !stat) return null;
  const initial = stat.challan ?? {};
  const keys = new Set([...Object.keys(initial), ...Object.keys(values)]);
  const dirty = [...keys].some((k) => (initial[k] ?? '') !== (values[k] ?? ''));
  const accept = () => {
    const latest = app.store.get<'voucher'>(voucherId) ?? rec;
    const s = latest.data.stat ?? stat;
    const challan = cleanChallan(values);
    const nextStat: VoucherStat = { ...s };
    if (challan) nextStat.challan = challan;
    else delete nextStat.challan;
    app.store.put({
      ...latest,
      data: { ...latest.data, stat: nextStat, alteredAt: new Date().toISOString() },
    });
    app.notify(`Challan details saved on ${books.voucherTypeName(rec)} No. ${rec.data.number}.`, 'success');
    onDone(true);
  };
  return (
    <DialogFrame title="Challan Details" width={520} onClose={() => onDone(false)}>
      <div style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        <div>
          <b>{books.voucherTypeName(rec)}</b> No. <b>{rec.data.number}</b> dt.{' '}
          <b>{formatDate(rec.data.date)}</b>
        </div>
        <div>
          {statTax(stat.taxType)?.label ?? stat.taxType} for {formatPeriod(stat.from, stat.to)} · Amount{' '}
          {formatAmount(books.voucherAmount(rec))}
        </div>
      </div>
      <TForm onAccept={accept} onQuit={() => onDone(false)} dirty={dirty} testId="t-challan-form">
        <ChallanFields
          taxType={stat.taxType}
          values={values}
          onChange={setValues}
          reference={rec.data.date}
        />
      </TForm>
    </DialogFrame>
  );
}

export function openChallanDetails(app: TallyApp, voucherId: string): Promise<boolean> {
  return app
    .openDialog<boolean>((close) => <ChallanDialog voucherId={voucherId} onDone={(saved) => close(saved)} />)
    .then(Boolean);
}
