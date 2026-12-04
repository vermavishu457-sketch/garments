'use client';

/**
 * Multi-currency screens (area "forex"):
 *
 *   forex.rates        { date? }   Rates of Exchange — per currency, as on a date: Standard Rate,
 *                                  Selling and Buying rate (last voucher rate + specified rate).
 *                                  Enter moves on, Ctrl+A saves, F2 changes the date, Alt+C
 *                                  creates a currency, Esc quits ("Quit?" when changed).
 *   report.forex-gain-loss { date? }  Unadjusted Forex Gain/Loss — every forex ledger (and its
 *                                  pending bills) revalued at the standard rate of the date.
 *                                  Enter → Ledger Vouchers, F2 date, F6 Rates of Exchange,
 *                                  Alt+J posts the "Adjust Forex Gain/Loss" journal,
 *                                  Ctrl+E / Ctrl+P export / print.
 *
 * Engine: lib/tally/engine/forex.ts.
 */
import { useMemo, useState } from 'react';
import {
  forexAdjustmentVoucher,
  forexGainLedger,
  formatForexAmount,
  lastVoucherRate,
  newForexGainLedger,
  rateRowOn,
  unrealisedForex,
  upsertRate,
  type RevalRow,
} from '@/lib/tally/engine/forex';
import { formatAmount, formatDate, formatDateWithDay, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { changeDate } from '../../ui/Dialogs';
import { AmountInput, TForm } from '../../ui/Form';
import { ReportCaption, ReportTable, type Column, type Row } from '../../ui/Report';
import { openMasterCreateDialog } from '../masters/quick-create';

const amt = (n: number | null | undefined) => (n ? formatAmount(n, { blankZero: true }) : '');
const rateText = (n: number | null | undefined) =>
  n ? formatAmount(n, { decimals: 4 }).replace(/0{1,2}$/, '') : '';
const dc = (n: number) => (n ? `${formatAmount(Math.abs(n))} ${n > 0 ? 'Dr' : 'Cr'}` : '');

/** Shown instead of a forex screen while F11 "Enable multiple currencies" is No. */
function MultiCurrencyOff({ title }: { title: string }) {
  const nav = useNav();
  useButtons([
    { key: 'F3', label: 'Company' },
    { key: 'F11', label: 'Features', action: () => nav.push('features') },
  ]);
  return (
    <div className="t-report" data-testid="t-fx-off">
      <div className="t-report-empty" role="alert">
        {title}: multiple currencies are not enabled for this company. Press <b>F11</b> (Company Features) and
        set <b>Enable multiple Currencies</b> to <b>Yes</b>.
      </div>
    </div>
  );
}

/* ================================================================= rates */

interface RateEdit {
  standard: number | null;
  selling: number | null;
  buying: number | null;
}

export function RatesOfExchange({ params }: { params: { date?: ISODate } }) {
  const app = useTally();
  const books = useBooks();
  const [date, setDate] = useState<ISODate>(() => params.date ?? app.date);
  if (!books.data.features.multiCurrency) return <MultiCurrencyOff title="Rates of Exchange" />;
  // A new date starts a fresh form (its own initial values and dirty state).
  return <RatesForm key={date} date={date} onDate={setDate} />;
}

function RatesForm({ date, onDate }: { date: ISODate; onDate: (d: ISODate) => void }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const currencies = useMemo(
    () => [...books.currencies.values()].sort((a, b) => a.data.symbol.localeCompare(b.data.symbol)),
    [books],
  );
  const initial = useMemo(() => {
    const out: Record<string, RateEdit> = {};
    for (const c of currencies) {
      const r = rateRowOn(c.data, date);
      out[c.id] = { standard: r?.standard ?? null, selling: r?.selling ?? null, buying: r?.buying ?? null };
    }
    return out;
    // Initial values are taken once per date (the screen is keyed by date).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [edits, setEdits] = useState<Record<string, RateEdit>>(initial);
  const value = (id: string): RateEdit =>
    edits[id] ?? initial[id] ?? { standard: null, selling: null, buying: null };
  const dirty = currencies.some((c) => JSON.stringify(value(c.id)) !== JSON.stringify(initial[c.id]));
  const set = (id: string, k: keyof RateEdit, v: number | null) =>
    setEdits((e) => ({ ...e, [id]: { ...(e[id] ?? value(id)), [k]: v === null ? null : Math.abs(v) } }));

  const accept = () => {
    const changed: TallyRecord<'currency'>[] = [];
    for (const c of currencies) {
      const v = value(c.id);
      if (JSON.stringify(v) === JSON.stringify(initial[c.id])) continue;
      changed.push({
        ...c,
        data: {
          ...c.data,
          rates: upsertRate(c.data.rates, date, {
            standard: v.standard ?? undefined,
            selling: v.selling ?? undefined,
            buying: v.buying ?? undefined,
          }),
        },
      });
    }
    if (changed.length) app.store.putMany(changed);
    app.notify(
      changed.length ? `Rates of Exchange saved for ${formatDate(date)}.` : 'No changes.',
      'success',
    );
    nav.pop();
  };

  const pickDate = async () => {
    if (dirty && !(await app.confirm('Quit without saving the rates of this date?', { defaultYes: false })))
      return;
    const d = await changeDate(app, date, 'Rates of Exchange as on');
    if (d) onDate(d);
  };
  const createCurrency = () => void openMasterCreateDialog(app, 'currency');

  useKeys((k) => {
    switch (k.combo) {
      case 'F2':
        void pickDate();
        return true;
      case 'Alt+C':
        createCurrency();
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Date', action: () => void pickDate() },
    { key: 'F3', label: 'Company' },
    { key: 'Alt+C', label: 'Create Currency', action: createCurrency },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  const columns: Column[] = [
    { key: 'cur', label: 'Currency', width: 'minmax(150px,1fr)' },
    { key: 'std', label: 'Standard Rate', width: 130, align: 'right' },
    { key: 'slast', label: 'Selling Rate', sub: 'Last Voucher Rate', width: 130, align: 'right' },
    { key: 'sspec', label: '', sub: 'Specified Rate', width: 130, align: 'right' },
    { key: 'blast', label: 'Buying Rate', sub: 'Last Voucher Rate', width: 130, align: 'right' },
    { key: 'bspec', label: '', sub: 'Specified Rate', width: 130, align: 'right' },
  ];
  const base = books.data.currencySymbol || '₹';
  const rows: Row[] = currencies.map((c, i) => {
    const v = value(c.id);
    const field = (k: keyof RateEdit, label: string) => (
      <AmountInput
        bare
        label={`${label} of ${c.data.symbol}`}
        value={v[k]}
        decimals={4}
        onChange={(x) => set(c.id, k, x)}
        testId={`t-fx-rate-${k}-${i}`}
      />
    );
    return {
      key: c.id,
      cells: {
        cur: (
          <span>
            <b>{c.data.symbol}</b> {c.data.formalName ? `(${c.data.formalName})` : ''}
            <span className="t-muted">
              {' '}
              {base}/{c.data.symbol}
            </span>
          </span>
        ),
        std: field('standard', 'Standard Rate'),
        slast: rateText(lastVoucherRate(books, c.id, date, 'selling')),
        sspec: field('selling', 'Selling Rate'),
        blast: rateText(lastVoucherRate(books, c.id, date, 'buying')),
        bspec: field('buying', 'Buying Rate'),
      },
    };
  });

  useReportExport(() => ({
    title: 'Rates of Exchange',
    subtitle: `As on ${formatDate(date)}`,
    columns: [
      'Currency',
      'Standard Rate',
      'Selling: Last Voucher Rate',
      'Selling: Specified Rate',
      'Buying: Last Voucher Rate',
      'Buying: Specified Rate',
    ],
    rows: currencies.map((c) => {
      const v = value(c.id);
      return [
        `${c.data.symbol} ${c.data.formalName}`.trim(),
        v.standard,
        lastVoucherRate(books, c.id, date, 'selling'),
        v.selling,
        lastVoucherRate(books, c.id, date, 'buying'),
        v.buying,
      ];
    }),
  }));

  return (
    <TForm onAccept={accept} dirty={dirty} testId="t-fx-rates">
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportCaption
            company={app.company?.data.name ?? ''}
            sub="Rates of Exchange"
            period={`As on ${formatDateWithDay(date)}`}
          />
        }
        emptyText="No currencies. Press Alt+C to create one."
        testId="t-fx-rates-table"
      />
    </TForm>
  );
}

/* ======================================================= forex gain/loss */

export function ForexGainLoss({ params }: { params: { date?: ISODate } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [date, setDate] = useState<ISODate>(() => params.date ?? app.date);
  const on = books.data.features.multiCurrency;
  const rows = useMemo(() => (on ? unrealisedForex(books, date) : []), [books, date, on]);
  const base = books.data.currencySymbol || '₹';
  const totals = useMemo(() => {
    let gain = 0;
    let loss = 0;
    for (const r of rows) {
      if (r.difference > 0) gain += r.difference;
      else loss -= r.difference;
    }
    return { gain: round2(gain), loss: round2(loss), net: round2(gain - loss) };
  }, [rows]);

  const pickDate = async () => {
    const d = await changeDate(app, date);
    if (d) setDate(d);
  };

  const adjust = async () => {
    const todo = rows.filter((r) => r.difference);
    if (!todo.length) {
      app.notify('There is no unadjusted forex gain or loss as on this date.');
      return;
    }
    const net = totals.net;
    const ok = await app.confirm(
      `Adjust Forex Gain/Loss of ${base} ${formatAmount(Math.abs(net))} ${net >= 0 ? '(Gain)' : '(Loss)'} as on ${formatDate(date)} with a Journal?`,
      { defaultYes: true },
    );
    if (!ok) return;
    let gainId = forexGainLedger(books)?.id;
    if (!gainId) {
      const rec = newForexGainLedger(books, net >= 0);
      app.store.put(rec);
      gainId = rec.id;
    }
    const vt =
      [...books.voucherTypes.values()].find((v) => v.data.name === 'Journal') ??
      [...books.voucherTypes.values()].find((v) => v.data.base === 'Journal');
    if (!vt) {
      app.notify('There is no Journal voucher type in this company.', 'error');
      return;
    }
    const data = forexAdjustmentVoucher(todo, {
      date,
      voucherTypeId: vt.id,
      gainLedgerId: gainId,
      number: books.nextVoucherNumber(vt.id),
      narration: `Forex Gain/Loss adjusted at the rates of exchange as on ${formatDate(date)}`,
    });
    if (!data) return;
    app.store.put({
      id: newId(),
      companyId: books.companyId,
      kind: 'voucher',
      data,
      deleted: false,
      updatedAt: '',
    });
    app.notify(
      `Journal No. ${data.number} posted: Forex ${net >= 0 ? 'Gain' : 'Loss'} ${base} ${formatAmount(Math.abs(net))}.`,
      'success',
    );
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F2':
      case 'Alt+F2':
        void pickDate();
        return true;
      case 'F6':
        nav.push('forex.rates', { date });
        return true;
      case 'Alt+J':
        void adjust();
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'F6', label: 'Rates of Exchange' },
    { key: 'Alt+J', label: 'Adjust Forex', disabled: !rows.some((r) => r.difference) },
    { key: 'Enter', label: 'Ledger Vouchers', bar: 'bottom', disabled: rows.length === 0 },
  ]);

  const curOf = (r: RevalRow) => books.currencies.get(r.currencyId)?.data;
  const columns: Column[] = [
    { key: 'name', label: 'Particulars', width: 'minmax(150px,1fr)' },
    { key: 'forex', label: 'Forex Amount', width: 150, align: 'right' },
    { key: 'rate', label: 'Rate', sub: `(${base})`, width: 90, align: 'right' },
    { key: 'book', label: 'Book Value', sub: `(${base})`, width: 140, align: 'right' },
    { key: 'reval', label: 'Revalued', sub: `(${base})`, width: 140, align: 'right' },
    { key: 'gain', label: 'Gain', width: 120, align: 'right' },
    { key: 'loss', label: 'Loss', width: 120, align: 'right' },
  ];
  const tableRows: Row[] = [];
  for (const r of rows) {
    const cur = curOf(r);
    const fx = (n: number) => (n ? `${formatForexAmount(Math.abs(n), cur)} ${n > 0 ? 'Dr' : 'Cr'}` : '');
    tableRows.push({
      key: r.ledgerId,
      bold: true,
      onEnter: () => nav.push('report.ledger-vouchers', { ledgerId: r.ledgerId }),
      cells: {
        name: books.ledgers.get(r.ledgerId)?.data.name ?? '',
        forex: fx(r.forex),
        rate: rateText(r.rate),
        book: dc(r.bookValue),
        reval: dc(r.revalued),
        gain: r.difference > 0 ? amt(r.difference) : '',
        loss: r.difference < 0 ? amt(-r.difference) : '',
      },
    });
    for (const b of r.bills) {
      tableRows.push({
        key: `${r.ledgerId}|${b.name}`,
        level: 1,
        italic: true,
        cells: {
          name: `${b.name}  (${formatDate(b.date)})`,
          forex: fx(b.forex),
          rate: '',
          book: dc(b.bookValue),
          reval: dc(b.revalued),
          gain: b.difference > 0 ? amt(b.difference) : '',
          loss: b.difference < 0 ? amt(-b.difference) : '',
        },
      });
    }
  }

  useReportExport(() => ({
    title: 'Unadjusted Forex Gain/Loss',
    subtitle: `As on ${formatDate(date)}`,
    columns: ['Particulars', 'Forex Amount', 'Rate', 'Book Value', 'Revalued', 'Gain', 'Loss'],
    rows: [
      ...rows.flatMap((r) => {
        const cur = curOf(r);
        const fxs = (n: number) => (n ? formatForexAmount(n, cur) : '');
        return [
          [
            books.ledgers.get(r.ledgerId)?.data.name ?? '',
            fxs(r.forex),
            r.rate,
            r.bookValue,
            r.revalued,
            r.difference > 0 ? r.difference : null,
            r.difference < 0 ? -r.difference : null,
          ],
          ...r.bills.map((b) => [
            `  ${b.name}`,
            fxs(b.forex),
            null,
            b.bookValue,
            b.revalued,
            b.difference > 0 ? b.difference : null,
            b.difference < 0 ? -b.difference : null,
          ]),
        ];
      }),
      ['Grand Total', '', null, null, null, totals.gain || null, totals.loss || null],
    ],
  }));

  if (!on) return <MultiCurrencyOff title="Forex Gain/Loss" />;
  return (
    <ReportTable
      columns={columns}
      rows={tableRows}
      headerTop={
        <ReportCaption
          company={app.company?.data.name ?? ''}
          sub="Unadjusted Forex Gain/Loss"
          period={`As on ${formatDate(date)}`}
        />
      }
      totals={{
        name: <span className="t-letter">Grand Total</span>,
        gain: amt(totals.gain),
        loss: amt(totals.loss),
      }}
      emptyText="No forex ledgers with a balance as on this date."
      testId="t-fx-gain-loss"
    />
  );
}
