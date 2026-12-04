'use client';

/**
 * report.cost-centres { view?, centreId?, ledgerId?, groupId?, categoryId?, from?, to? }
 *
 *   (no view)  Cost Centres menu: Category Summary / Cost Centre Break-up / Ledger Break-up / Group Break-up
 *   category   Category Summary: categories → centre tree with Debit / Credit / Closing Balance
 *   centre     Cost Centre Break-up: ledger-wise figures of one centre (sub-centres included)
 *   vouchers   the vouchers of one ledger (or all) allocated to a centre → Enter opens the voucher
 *   ledger     Ledger Break-up: a ledger's figures per cost centre (+ Not Allocated)
 *   group      Group Break-up: the same for every ledger under a group
 *
 * Feature-gated on F11 "Enable Cost Centres".
 */
import { useMemo } from 'react';
import {
  categorySummary,
  centreLedgerBreakup,
  centreVouchers,
  ledgersCentreBreakup,
  totalOf,
  type BreakupRow,
  type CostBalance,
} from '@/lib/tally/engine/costing';
import { formatDate, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ListOption } from '../../ui/ListPopup';
import type { MenuItem } from '../../ui/MenuPanel';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { pickFromList, ReportHead } from '../reports-books/common';
import { exportRows, VirtualTable, type VRow } from '../reports-books/VirtualTable';
import {
  amt,
  Caption,
  ContextBar,
  dc,
  FeatureOff,
  GrandTotal,
  PickMaster,
  ReportMenu,
  useAdvPeriod,
  useFeatureOn,
} from './common';

export type CostView = 'category' | 'centre' | 'vouchers' | 'ledger' | 'group';

export interface CostParams {
  view?: CostView;
  centreId?: string | null;
  ledgerId?: string | null;
  groupId?: string | null;
  categoryId?: string | null;
  from?: string;
  to?: string;
}

const TITLES: Record<CostView, string> = {
  category: 'Category Summary',
  centre: 'Cost Centre Break-up',
  vouchers: 'Cost Centre Vouchers',
  ledger: 'Ledger Break-up',
  group: 'Group Break-up',
};

export function costTitle(p: CostParams): string {
  return p.view ? TITLES[p.view] : 'Cost Centres';
}

const AMOUNT_COLUMNS: Column[] = [
  { key: 'dr', label: 'Debit', width: 140, align: 'right' },
  { key: 'cr', label: 'Credit', width: 140, align: 'right' },
  { key: 'cl', label: 'Closing Balance', width: 160, align: 'right' },
];

function balanceCells(b: CostBalance) {
  return { dr: amt(b.debit), cr: amt(b.credit), cl: dc(b.closing) };
}
function balanceExport(b: CostBalance): (number | null)[] {
  return [b.debit || null, b.credit || null, b.closing || null];
}

export function CostCentres({ params }: { params: CostParams }) {
  const on = useFeatureOn('costCentres');
  if (!on) return <FeatureOff title="Cost Centres" feature="costCentres" />;
  switch (params.view) {
    case 'category':
      return <CategorySummary params={params} />;
    case 'centre':
      return params.centreId ? <CentreBreakup params={params} /> : <PickCentre params={params} />;
    case 'vouchers':
      return <CentreVouchers params={params} />;
    case 'ledger':
      return params.ledgerId ? <LedgerBreakup params={params} /> : <PickLedger params={params} />;
    case 'group':
      return params.groupId ? <LedgerBreakup params={params} /> : <PickGroup params={params} />;
    default:
      return <CostMenu />;
  }
}

function CostMenu() {
  const nav = useNav();
  const items: MenuItem[] = [
    { type: 'header', label: 'COST CENTRES' },
    {
      label: 'Category Summary',
      hotkey: 'c',
      action: () => nav.push('report.cost-centres', { view: 'category' }),
    },
    {
      label: 'Cost Centre Break-up',
      hotkey: 'b',
      action: () => nav.push('report.cost-centres', { view: 'centre' }),
    },
    {
      label: 'Ledger Break-up',
      hotkey: 'l',
      action: () => nav.push('report.cost-centres', { view: 'ledger' }),
    },
    {
      label: 'Group Break-up',
      hotkey: 'g',
      action: () => nav.push('report.cost-centres', { view: 'group' }),
    },
    { type: 'gap' },
    { label: 'Quit', hotkey: 'q', action: () => nav.pop() },
  ];
  return <ReportMenu title="Cost Centres" items={items} testId="t-aa-cost-menu" />;
}

/* ------------------------------------------------------------ pickers */

function centreOptions(books: ReturnType<typeof useBooks>): ListOption[] {
  return [...books.costCentres.values()]
    .map((c) => ({
      id: c.id,
      label: c.data.name,
      sub: books.costCategories.get(c.data.categoryId)?.data.name ?? '',
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function PickCentre({ params }: { params: CostParams }) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => centreOptions(books), [books]);
  return (
    <PickMaster
      label="Name of Cost Centre"
      title="List of Cost Centres"
      options={options}
      createScreen="costCentre.create"
      emptyText="No cost centres yet. Press Alt+C to create one."
      onPick={(id) => nav.replace('report.cost-centres', { ...params, centreId: id })}
      testId="t-aa-pick-centre"
    />
  );
}

function PickLedger({ params }: { params: CostParams }) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo<ListOption[]>(() => {
    const out = [...books.ledgers.values()].map((l) => ({
      id: l.id,
      label: l.data.name,
      sub: books.groups.get(l.data.groupId ?? '')?.data.name ?? 'Primary',
      cc: l.data.costCentresApplicable,
    }));
    // Ledgers with cost centres applicable first.
    out.sort((a, b) => Number(b.cc) - Number(a.cc) || a.label.localeCompare(b.label));
    return out.map(({ cc: _cc, ...o }) => o);
  }, [books]);
  return (
    <PickMaster
      label="Name of Ledger"
      title="List of Ledger Accounts"
      options={options}
      onPick={(id) => nav.replace('report.cost-centres', { ...params, ledgerId: id })}
      testId="t-aa-pick-ledger"
    />
  );
}

function PickGroup({ params }: { params: CostParams }) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(
    () =>
      [...books.groups.values()]
        .map((g) => ({ id: g.id, label: g.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [books],
  );
  return (
    <PickMaster
      label="Name of Group"
      title="List of Groups"
      options={options}
      onPick={(id) => nav.replace('report.cost-centres', { ...params, groupId: id })}
      testId="t-aa-pick-group"
    />
  );
}

/* ---------------------------------------------------- category summary */

function CategorySummary({ params }: { params: CostParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const categoryId = params.categoryId ?? null;
  const all = useMemo(() => categorySummary(books, period.from, period.to), [books, period.from, period.to]);
  const list = useMemo(() => {
    if (!categoryId) return all;
    const out: typeof all = [];
    let inCat = false;
    for (const r of all) {
      if (r.type === 'category') inCat = r.id === categoryId;
      if (inCat) out.push(r);
    }
    return out;
  }, [all, categoryId]);
  const total = useMemo(() => totalOf(list.filter((r) => r.type === 'category')), [list]);

  const columns: Column[] = [{ key: 'name', label: 'Particulars' }, ...AMOUNT_COLUMNS];
  const rows = useMemo<Row[]>(
    () =>
      list.map((r) => ({
        key: r.key,
        level: r.level,
        bold: r.type === 'category',
        className: r.type === 'category' ? 't-aa-cat' : r.level > 1 ? 't-aa-sub' : '',
        cells: { name: r.name, ...balanceCells(r.balance) },
        onEnter:
          r.type === 'centre'
            ? () =>
                nav.push('report.cost-centres', {
                  view: 'centre',
                  centreId: r.id,
                  from: period.from,
                  to: period.to,
                })
            : undefined,
      })),
    [list, nav, period.from, period.to],
  );

  const pickCategory = () => {
    const options = [
      { id: '__all__', label: 'All Categories', special: true },
      ...[...books.costCategories.values()]
        .map((c) => ({ id: c.id, label: c.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ];
    void pickFromList(app, {
      heading: 'Name of Cost Category',
      listTitle: 'List of Cost Categories',
      options,
      initialId: categoryId,
    }).then((id) => {
      if (id)
        nav.replace('report.cost-centres', {
          ...params,
          view: 'category',
          categoryId: id === '__all__' ? null : id,
          from: period.from,
          to: period.to,
        });
    });
  };

  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      pickCategory();
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Category' },
  ]);
  useReportExport(() => ({
    title: 'Category Summary',
    subtitle: period.text,
    columns: ['Particulars', 'Debit', 'Credit', 'Closing Balance'],
    rows: [
      ...list.map((r) => [`${'  '.repeat(r.level)}${r.name}`, ...balanceExport(r.balance)]),
      ['Grand Total', ...balanceExport(total)],
    ],
  }));

  const catName = categoryId ? books.costCategories.get(categoryId)?.data.name : null;
  return (
    <div className="t-aa-screen" data-testid="t-aa-category-summary">
      {catName ? (
        <ContextBar
          left={
            <>
              Cost Category: <b>{catName}</b>
            </>
          }
        />
      ) : null}
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={period.text} />}
        totals={{ name: <GrandTotal />, ...balanceCells(total) }}
        emptyText="No cost categories or cost centres. Create them from Gateway > Create (Cost Centre)."
        testId="t-aa-category-table"
      />
    </div>
  );
}

/* ----------------------------------------------- cost centre break-up */

function CentreBreakup({ params }: { params: CostParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const centreId = params.centreId!;
  const centre = books.costCentres.get(centreId);
  const list = useMemo(
    () => centreLedgerBreakup(books, centreId, period.from, period.to),
    [books, centreId, period.from, period.to],
  );
  const total = useMemo(() => totalOf(list), [list]);
  const columns: Column[] = [{ key: 'name', label: 'Particulars' }, ...AMOUNT_COLUMNS];
  const rows = useMemo<Row[]>(
    () =>
      list.map((r) => ({
        key: r.id ?? 'none',
        cells: { name: r.name, ...balanceCells(r.balance) },
        onEnter: () =>
          nav.push('report.cost-centres', {
            view: 'vouchers',
            centreId,
            ledgerId: r.id,
            from: period.from,
            to: period.to,
          }),
      })),
    [list, nav, centreId, period.from, period.to],
  );
  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      void pickFromList(app, {
        heading: 'Name of Cost Centre',
        listTitle: 'List of Cost Centres',
        options: centreOptions(books),
        initialId: centreId,
      }).then(
        (id) =>
          id &&
          nav.replace('report.cost-centres', { ...params, centreId: id, from: period.from, to: period.to }),
      );
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Cost Centre' },
  ]);
  useReportExport(() => ({
    title: `Cost Centre Break-up: ${centre?.data.name ?? ''}`,
    subtitle: period.text,
    columns: ['Particulars', 'Debit', 'Credit', 'Closing Balance'],
    rows: [
      ...list.map((r) => [r.name, ...balanceExport(r.balance)]),
      ['Grand Total', ...balanceExport(total)],
    ],
  }));
  return (
    <div className="t-aa-screen" data-testid="t-aa-centre-breakup">
      <ContextBar
        left={
          <>
            Cost Centre: <b data-testid="t-aa-centre-name">{centre?.data.name ?? '(deleted)'}</b>
          </>
        }
      />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={period.text} />}
        totals={{ name: <GrandTotal />, ...balanceCells(total) }}
        emptyText="Nothing allocated to this cost centre in the period."
        testId="t-aa-centre-table"
      />
    </div>
  );
}

/* ------------------------------------------------ centre vouchers */

function CentreVouchers({ params }: { params: CostParams }) {
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const centreId = params.centreId ?? '';
  const ledgerId = params.ledgerId ?? null;
  const centre = books.costCentres.get(centreId);
  const ledger = ledgerId ? books.ledgers.get(ledgerId) : null;
  const list = useMemo(
    () => centreVouchers(books, centreId, ledgerId, period.from, period.to),
    [books, centreId, ledgerId, period.from, period.to],
  );
  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 86 },
    { key: 'part', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 130 },
    { key: 'no', label: 'Vch No.', width: 90 },
    { key: 'dr', label: 'Debit', width: 140, align: 'right' },
    { key: 'cr', label: 'Credit', width: 140, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      list.map((p, i) => {
        const v = books.voucherById.get(p.voucherId);
        const sub = p.centreId !== centreId ? books.costCentres.get(p.centreId)?.data.name : null;
        const part = v ? books.particularsOf(v) : '';
        return {
          key: `${p.voucherId}|${p.ledgerId}|${p.centreId}|${i}`,
          onEnter: () => nav.push('voucher.entry', { voucherId: p.voucherId }),
          cells: {
            date: formatDate(p.date),
            part: (
              <>
                <b>{ledgerId ? part : (books.ledgers.get(p.ledgerId)?.data.name ?? '')}</b>
                {sub ? <span className="t-rb-tag">({sub})</span> : null}
              </>
            ),
            type: v ? books.voucherTypeName(v) : '',
            no: v?.data.number ?? '',
            dr: p.amount > 0 ? amt(p.amount) : '',
            cr: p.amount < 0 ? amt(-p.amount) : '',
          },
          text: {
            date: formatDate(p.date),
            part: ledgerId ? part : (books.ledgers.get(p.ledgerId)?.data.name ?? ''),
            type: v ? books.voucherTypeName(v) : '',
            no: v?.data.number ?? '',
            dr: p.amount > 0 ? p.amount : null,
            cr: p.amount < 0 ? -p.amount : null,
          },
        };
      }),
    [list, books, nav, centreId, ledgerId],
  );
  const totals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const p of list) {
      if (p.amount > 0) dr += p.amount;
      else cr -= p.amount;
    }
    return { dr: round2(dr), cr: round2(cr) };
  }, [list]);
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  const title = `${centre?.data.name ?? ''}${ledger ? ` — ${ledger.data.name}` : ''}`;
  useReportExport(() => ({
    title: `Cost Centre Vouchers: ${title}`,
    subtitle: period.text,
    columns: ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit', 'Credit'],
    rows: [...exportRows(columns, rows), ['', 'Total', '', '', totals.dr || null, totals.cr || null]],
  }));
  return (
    <div className="t-aa-screen" data-testid="t-aa-centre-vouchers">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title={<>Cost Centre: {centre?.data.name ?? ''}</>}
            sub={ledger ? `Ledger: ${ledger.data.name}` : undefined}
            right={period.text}
          />
        }
        totals={{ part: <span className="t-rb-letter">Total</span>, dr: amt(totals.dr), cr: amt(totals.cr) }}
        emptyText="No vouchers in this period."
        testId="t-aa-vouchers-table"
      />
    </div>
  );
}

/* ---------------------------------------------- ledger / group break-up */

function LedgerBreakup({ params }: { params: CostParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const isGroup = params.view === 'group';
  const id = (isGroup ? params.groupId : params.ledgerId) ?? '';
  const name = isGroup ? books.groups.get(id)?.data.name : books.ledgers.get(id)?.data.name;
  const ledgerIds = useMemo(() => (isGroup ? books.ledgersUnder(id) : [id]), [books, isGroup, id]);
  const list = useMemo<BreakupRow[]>(
    () => ledgersCentreBreakup(books, ledgerIds, period.from, period.to),
    [books, ledgerIds, period.from, period.to],
  );
  const total = useMemo(() => totalOf(list), [list]);
  const columns: Column[] = [{ key: 'name', label: 'Particulars' }, ...AMOUNT_COLUMNS];
  const rows = useMemo<Row[]>(
    () =>
      list.map((r) => ({
        key: r.id ?? '__none__',
        italic: r.id === null,
        cells: { name: r.name, ...balanceCells(r.balance) },
        onEnter: () => {
          if (r.id === null) {
            if (isGroup) nav.push('report.group-summary', { groupId: id, from: period.from, to: period.to });
            else nav.push('report.ledger-vouchers', { ledgerId: id, from: period.from, to: period.to });
          } else if (isGroup)
            nav.push('report.cost-centres', {
              view: 'centre',
              centreId: r.id,
              from: period.from,
              to: period.to,
            });
          else
            nav.push('report.cost-centres', {
              view: 'vouchers',
              centreId: r.id,
              ledgerId: id,
              from: period.from,
              to: period.to,
            });
        },
      })),
    [list, nav, isGroup, id, period.from, period.to],
  );
  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      const options = isGroup
        ? [...books.groups.values()].map((g) => ({ id: g.id, label: g.data.name }))
        : [...books.ledgers.values()].map((l) => ({ id: l.id, label: l.data.name }));
      options.sort((a, b) => a.label.localeCompare(b.label));
      void pickFromList(app, {
        heading: isGroup ? 'Name of Group' : 'Name of Ledger',
        listTitle: isGroup ? 'List of Groups' : 'List of Ledger Accounts',
        options,
        initialId: id,
      }).then(
        (next) =>
          next &&
          nav.replace('report.cost-centres', {
            ...params,
            [isGroup ? 'groupId' : 'ledgerId']: next,
            from: period.from,
            to: period.to,
          }),
      );
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: isGroup ? 'Group' : 'Ledger' },
  ]);
  const title = isGroup ? 'Group Break-up' : 'Ledger Break-up';
  useReportExport(() => ({
    title: `${title}: ${name ?? ''}`,
    subtitle: period.text,
    columns: ['Cost Centre', 'Debit', 'Credit', 'Closing Balance'],
    rows: [
      ...list.map((r) => [r.name, ...balanceExport(r.balance)]),
      ['Grand Total', ...balanceExport(total)],
    ],
  }));
  return (
    <div className="t-aa-screen" data-testid={isGroup ? 't-aa-group-breakup' : 't-aa-ledger-breakup'}>
      <ContextBar
        left={
          <>
            {isGroup ? 'Group' : 'Ledger'}: <b data-testid="t-aa-breakup-name">{name ?? '(deleted)'}</b>
          </>
        }
      />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={period.text} />}
        totals={{ name: <GrandTotal />, ...balanceCells(total) }}
        emptyText="No transactions in this period."
        testId="t-aa-breakup-table"
      />
    </div>
  );
}
