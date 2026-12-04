'use client';

/**
 * Interest Calculations (feature "Enable Interest Calculation").
 *
 *   report.interest { view?, ledgerId?, from?, to? }
 *     (no view)   menu: Interest Receivable / Interest Payable / Ledger Interest / Interest Parameters
 *     receivable  every interest-applicable ledger with its debit (receivable) interest
 *     payable     … with its credit (payable) interest
 *     ledger      one ledger: each date range From / To, Balance, Days, Rate, Interest Dr / Cr
 *
 *   utility.interest-params { ledgerId? }
 *     Activate interest calculation, Rate %, Per, On, Rounding (+ limit) of a ledger.
 *
 * Simple interest on the daily closing balance (lib/tally/engine/interest.ts).
 * F6 opens the interest parameters of the highlighted / shown ledger.
 */
import { useMemo, useState } from 'react';
import {
  INTEREST_ON_LABELS,
  INTEREST_PER_LABELS,
  INTEREST_ROUNDING_LABELS,
  interestParamsOf,
  interestSummary,
  ledgerInterest,
  type InterestParams,
} from '@/lib/tally/engine/interest';
import { formatAmount, formatDate, round2 } from '@/lib/tally/format';
import type { InterestOn, InterestPer, InterestRounding, Ledger } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { ChoiceInput, NumberInput, TForm, YesNoInput } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import type { MenuItem } from '../../ui/MenuPanel';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { pickFromList, ReportHead } from '../reports-books/common';
import { exportRows, VirtualTable, type VRow } from '../reports-books/VirtualTable';
import {
  amt,
  Caption,
  dc,
  FeatureOff,
  GrandTotal,
  PickMaster,
  ReportMenu,
  useAdvPeriod,
  useFeatureOn,
} from './common';

export type InterestView = 'receivable' | 'payable' | 'ledger';

export interface InterestReportParams {
  view?: InterestView;
  ledgerId?: string | null;
  from?: string;
  to?: string;
}

export function interestTitle(p: InterestReportParams): string {
  switch (p.view) {
    case 'receivable':
      return 'Interest Receivable';
    case 'payable':
      return 'Interest Payable';
    case 'ledger':
      return 'Ledger Interest';
    default:
      return 'Interest Calculations';
  }
}

/** "12 % per 365-day Year on All Balances". */
export function paramsText(p: InterestParams): string {
  const round = p.rounding === 'none' ? '' : `, ${INTEREST_ROUNDING_LABELS[p.rounding]} to ${p.roundLimit}`;
  return `${formatAmount(p.rate)} % per ${INTEREST_PER_LABELS[p.per]} on ${INTEREST_ON_LABELS[p.on]}${round}`;
}

export function InterestReport({ params }: { params: InterestReportParams }) {
  const on = useFeatureOn('interest');
  if (!on) return <FeatureOff title="Interest Calculations" feature="interest" />;
  switch (params.view) {
    case 'receivable':
    case 'payable':
      return <InterestSummary params={params} side={params.view} />;
    case 'ledger':
      return params.ledgerId ? (
        <LedgerInterest params={params} />
      ) : (
        <PickInterestLedger next="report.interest" nextParams={{ ...params }} />
      );
    default:
      return <InterestMenu />;
  }
}

function InterestMenu() {
  const nav = useNav();
  const items: MenuItem[] = [
    { type: 'header', label: 'INTEREST CALCULATIONS' },
    {
      label: 'Interest Receivable',
      hotkey: 'r',
      action: () => nav.push('report.interest', { view: 'receivable' }),
    },
    {
      label: 'Interest Payable',
      hotkey: 'p',
      action: () => nav.push('report.interest', { view: 'payable' }),
    },
    { label: 'Ledger Interest', hotkey: 'l', action: () => nav.push('report.interest', { view: 'ledger' }) },
    { type: 'gap' },
    { label: 'Interest Parameters', hotkey: 'i', action: () => nav.push('utility.interest-params') },
    { type: 'gap' },
    { label: 'Quit', hotkey: 'q', action: () => nav.pop() },
  ];
  return <ReportMenu title="Interest Calculations" items={items} testId="t-aa-interest-menu" />;
}

/** Ledger list with interest-applicable ledgers first. */
function interestLedgerOptions(books: ReturnType<typeof useBooks>): ListOption[] {
  const out = [...books.ledgers.values()]
    .filter((l) => !l.data.special)
    .map((l) => ({
      id: l.id,
      label: l.data.name,
      sub: l.data.interestApplicable
        ? `${formatAmount(l.data.interestRate ?? 0)} %`
        : (books.groups.get(l.data.groupId ?? '')?.data.name ?? ''),
      on: Boolean(l.data.interestApplicable),
    }));
  out.sort((a, b) => Number(b.on) - Number(a.on) || a.label.localeCompare(b.label));
  return out.map(({ on: _on, ...o }) => o);
}

function PickInterestLedger({ next, nextParams }: { next: string; nextParams: Record<string, unknown> }) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => interestLedgerOptions(books), [books]);
  return (
    <PickMaster
      label="Name of Ledger"
      title="List of Ledger Accounts"
      options={options}
      onPick={(id) => nav.replace(next, { ...nextParams, ledgerId: id })}
      testId="t-aa-pick-interest-ledger"
    />
  );
}

/* ------------------------------------------------- receivable / payable */

function InterestSummary({ params, side }: { params: InterestReportParams; side: 'receivable' | 'payable' }) {
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const list = useMemo(() => interestSummary(books, period.from, period.to), [books, period.from, period.to]);
  const value = (r: (typeof list)[number]) => (side === 'receivable' ? r.debit : r.credit);
  const total = useMemo(
    () => round2(list.reduce((s, r) => s + (side === 'receivable' ? r.debit : r.credit), 0)),
    [list, side],
  );
  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'rate', label: 'Rate', width: 90, align: 'right' },
    { key: 'bal', label: 'Closing Balance', width: 160, align: 'right' },
    {
      key: 'int',
      label: side === 'receivable' ? 'Interest Receivable' : 'Interest Payable',
      width: 160,
      align: 'right',
    },
  ];
  const rows = useMemo<Row[]>(
    () =>
      list.map((r) => ({
        key: r.ledgerId,
        cells: {
          name: r.name,
          rate: `${formatAmount(r.params.rate)} %`,
          bal: dc(r.closing),
          int: amt(side === 'receivable' ? r.debit : r.credit),
        },
        onEnter: () =>
          nav.push('report.interest', {
            view: 'ledger',
            ledgerId: r.ledgerId,
            from: period.from,
            to: period.to,
          }),
      })),
    [list, nav, side, period.from, period.to],
  );
  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      nav.replace('report.interest', {
        view: side === 'receivable' ? 'payable' : 'receivable',
        from: period.from,
        to: period.to,
      });
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: side === 'receivable' ? 'Payable' : 'Receivable' },
    { key: 'F6', label: 'Interest Params' },
  ]);
  useReportExport(() => ({
    title: interestTitle({ view: side }),
    subtitle: period.text,
    columns: ['Particulars', 'Rate %', 'Closing Balance', 'Interest'],
    rows: [
      ...list.map((r) => [r.name, r.params.rate, dc(r.closing), value(r) || null]),
      ['Grand Total', null, null, total || null],
    ],
  }));
  return (
    <div className="t-aa-screen" data-testid={`t-aa-interest-${side}`}>
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={period.text} />}
        totals={{ name: <GrandTotal />, int: amt(total) }}
        onKey={(combo, row) => {
          if (combo === 'F6') {
            nav.push('utility.interest-params', row ? { ledgerId: row.key } : {});
            return true;
          }
          return false;
        }}
        emptyText="No ledger has interest calculation activated. Use Interest Parameters (Alt+G) or the ledger master."
        testId="t-aa-interest-table"
      />
    </div>
  );
}

/* ----------------------------------------------------- ledger interest */

function LedgerInterest({ params }: { params: InterestReportParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const ledgerId = params.ledgerId!;
  const ledger = books.ledgers.get(ledgerId);
  const p = useMemo(() => interestParamsOf(ledger?.data ?? {}), [ledger]);
  const result = useMemo(
    () => ledgerInterest(books, ledgerId, period.from, period.to, p),
    [books, ledgerId, period.from, period.to, p],
  );
  const columns: Column[] = [
    { key: 'from', label: 'From', width: 90 },
    { key: 'to', label: 'To', width: 90 },
    { key: 'bal', label: 'Balance' },
    { key: 'days', label: 'Days', width: 60, align: 'right' },
    { key: 'rate', label: 'Rate', width: 80, align: 'right' },
    { key: 'dr', label: 'Interest', sub: 'Debit', width: 140, align: 'right' },
    { key: 'cr', label: '', sub: 'Credit', width: 140, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      result.lines.map((l, i) => ({
        key: `${l.from}|${i}`,
        onEnter: () => nav.push('report.ledger-vouchers', { ledgerId, from: l.from, to: l.to }),
        cells: {
          from: formatDate(l.from),
          to: formatDate(l.to),
          bal: dc(l.balance),
          days: String(l.days),
          rate: l.rate ? `${formatAmount(l.rate)} %` : '',
          dr: l.interest > 0 ? amt(l.interest) : '',
          cr: l.interest < 0 ? amt(-l.interest) : '',
        },
        text: {
          from: formatDate(l.from),
          to: formatDate(l.to),
          bal: dc(l.balance),
          days: l.days,
          rate: l.rate || null,
          dr: l.interest > 0 ? l.interest : null,
          cr: l.interest < 0 ? -l.interest : null,
        },
      })),
    [result, nav, ledgerId],
  );
  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        void pickFromList(app, {
          heading: 'Name of Ledger',
          listTitle: 'List of Ledger Accounts',
          options: interestLedgerOptions(books),
          initialId: ledgerId,
        }).then(
          (id) =>
            id &&
            nav.replace('report.interest', {
              view: 'ledger',
              ledgerId: id,
              from: period.from,
              to: period.to,
            }),
        );
        return true;
      case 'F6':
        nav.push('utility.interest-params', { ledgerId });
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Ledger' },
    { key: 'F6', label: 'Interest Params' },
  ]);
  const name = ledger?.data.name ?? '';
  useReportExport(() => ({
    title: `Ledger Interest: ${name}`,
    subtitle: `${period.text} — ${paramsText(p)}`,
    columns: ['From', 'To', 'Balance', 'Days', 'Rate %', 'Interest Dr', 'Interest Cr'],
    rows: [
      ...exportRows(columns, rows),
      ['', '', 'Total', null, null, result.debit || null, result.credit || null],
    ],
  }));
  const active = Boolean(ledger?.data.interestApplicable);
  return (
    <div className="t-aa-screen" data-testid="t-aa-ledger-interest">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title={
              <>
                Ledger: <span data-testid="t-aa-interest-ledger">{name}</span>
              </>
            }
            sub={
              active ? (
                <span data-testid="t-aa-interest-params">{paramsText(p)}</span>
              ) : (
                <span className="t-aa-note">
                  Interest calculation is not activated for this ledger (F6: Interest Parameters).
                </span>
              )
            }
            right={period.text}
          />
        }
        totals={{
          bal: <span className="t-rb-letter">Total</span>,
          dr: amt(result.debit),
          cr: amt(result.credit),
        }}
        emptyText="No balance in this period."
        testId="t-aa-ledger-interest-table"
      />
    </div>
  );
}

/* ------------------------------------------------- interest parameters */

const PER_CHOICES = (Object.keys(INTEREST_PER_LABELS) as InterestPer[]).map((value) => ({
  value,
  label: INTEREST_PER_LABELS[value],
}));
const ON_CHOICES = (Object.keys(INTEREST_ON_LABELS) as InterestOn[]).map((value) => ({
  value,
  label: INTEREST_ON_LABELS[value],
}));
const ROUND_CHOICES = (Object.keys(INTEREST_ROUNDING_LABELS) as InterestRounding[]).map((value) => ({
  value,
  label: INTEREST_ROUNDING_LABELS[value],
}));

export function InterestParamsScreen({ params }: { params: { ledgerId?: string | null } }) {
  const on = useFeatureOn('interest');
  if (!on) return <FeatureOff title="Interest Parameters" feature="interest" />;
  if (!params.ledgerId) return <PickInterestLedger next="utility.interest-params" nextParams={{}} />;
  return <InterestParamsForm key={params.ledgerId} ledgerId={params.ledgerId} />;
}

interface ParamsDraft {
  active: boolean;
  rate: number | null;
  per: InterestPer;
  on: InterestOn;
  rounding: InterestRounding;
  limit: number | null;
}

function draftOf(l: Ledger | undefined): ParamsDraft {
  const p = interestParamsOf(l ?? {});
  return {
    active: Boolean(l?.interestApplicable),
    rate: l?.interestRate ?? null,
    per: p.per,
    on: p.on,
    rounding: p.rounding,
    limit: p.roundLimit,
  };
}

function InterestParamsForm({ ledgerId }: { ledgerId: string }) {
  const app = useTally();
  const nav = useNav();
  const record = app.store.get<'ledger'>(ledgerId);
  const [initial] = useState(() => draftOf(record?.data));
  const [d, setD] = useState<ParamsDraft>(initial);
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const set = <K extends keyof ParamsDraft>(k: K, v: ParamsDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const LW = 260;

  const accept = () => {
    const current = app.store.get<'ledger'>(ledgerId);
    if (!current) {
      app.notify('This ledger no longer exists.', 'error');
      return false;
    }
    if (d.active && (d.rate === null || d.rate <= 0)) {
      app.notify('Enter the rate of interest.', 'error');
      return false;
    }
    const data: Ledger = { ...current.data, interestApplicable: d.active || undefined };
    if (d.active) {
      data.interestRate = round2(d.rate ?? 0);
      data.interestPer = d.per;
      data.interestOn = d.on;
      data.interestRounding = d.rounding;
      data.interestRoundLimit = d.rounding === 'none' ? undefined : d.limit && d.limit > 0 ? d.limit : 1;
    }
    app.store.put({ ...current, data, updatedAt: new Date().toISOString() });
    app.notify(`Interest parameters saved for ${current.data.name}.`, 'success');
    nav.pop();
  };

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  if (!record) {
    return <div className="t-aa-empty">This ledger no longer exists.</div>;
  }
  return (
    <div className="t-aa-form" data-testid="t-aa-interest-params">
      <div className="t-aa-form-box">
        <div className="t-aa-form-title">Interest Parameters</div>
        <div className="t-aa-form-ledger">
          Ledger: <b data-testid="t-aa-params-ledger">{record.data.name}</b>
        </div>
        <TForm onAccept={accept} dirty={dirty} testId="t-aa-params-form">
          <YesNoInput
            label="Activate interest calculation"
            value={d.active}
            onChange={(v) => set('active', v)}
            labelWidth={LW}
            testId="t-aa-int-active"
          />
          {d.active ? (
            <>
              <NumberInput
                label="Rate"
                value={d.rate}
                onChange={(v) => set('rate', v)}
                suffix="%"
                decimals={4}
                min={0}
                labelWidth={LW}
                width={90}
                testId="t-aa-int-rate"
              />
              <ChoiceInput
                label="Per"
                title="Interest Style"
                choices={PER_CHOICES}
                value={d.per}
                onChange={(v) => set('per', v)}
                labelWidth={LW}
                testId="t-aa-int-per"
              />
              <ChoiceInput
                label="On"
                title="Interest Balances"
                choices={ON_CHOICES}
                value={d.on}
                onChange={(v) => set('on', v)}
                labelWidth={LW}
                testId="t-aa-int-on"
              />
              <ChoiceInput
                label="Rounding"
                title="Rounding Method"
                choices={ROUND_CHOICES}
                value={d.rounding}
                onChange={(v) => set('rounding', v)}
                labelWidth={LW}
                testId="t-aa-int-rounding"
              />
              {d.rounding !== 'none' ? (
                <NumberInput
                  label="Rounding limit"
                  value={d.limit}
                  onChange={(v) => set('limit', v)}
                  decimals={2}
                  min={0}
                  labelWidth={LW}
                  width={90}
                  testId="t-aa-int-limit"
                />
              ) : null}
            </>
          ) : null}
        </TForm>
      </div>
    </div>
  );
}
