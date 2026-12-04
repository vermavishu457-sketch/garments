'use client';

/**
 * Consolidated reports of a Group Company (company-tools), one column per member + Total:
 *   group.balance-sheet  { groupId?, member?, from?, to? }
 *   group.profit-loss    { groupId?, member?, from?, to? }   (vertical: incomes, (-) costs, Gross / Nett Profit)
 *   group.trial-balance  { groupId?, member?, from?, to? }
 *   group.group-summary  { groupId?, groupName?, member?, from?, to? }
 *   group.ledger         { groupId?, memberId, ledgerId, from?, to? }  a member's own Ledger Vouchers
 * Ledgers and groups are merged by name (lib/tally/engine/consolidate.ts). Enter drills down: a
 * group → its consolidated Group Summary, a ledger → that member's Ledger Vouchers (List of Member
 * Companies when several have it). F4 shows one member's own report; Alt+F1 detailed/condensed;
 * F2 / Alt+F2 period; Ctrl+E export, Ctrl+P print (core/export contract); Esc back.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import {
  consolidatedBalanceSheet,
  consolidatedGroupSummary,
  consolidatedProfitAndLoss,
  consolidatedTrialBalance,
  flattenRows,
  groupMembers,
  isGroupCompany,
  membersWithLedger,
  type ConsRow,
  type Member,
} from '@/lib/tally/engine/consolidate';
import { formatAmount, formatDate, formatDrCr } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally, type Nav, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { ReportCaption, ReportTable, type Column, type Row } from '../../ui/Report';
import { PickMaster, useAdvPeriod } from '../adv-accounts/common';
import { pickFromList } from '../reports-books/common';
import { ledgerVouchers } from '../reports-financial/model';
import './company-tools.css';

export interface GroupReportParams {
  groupId?: string;
  member?: string;
  groupName?: string;
  from?: ISODate;
  to?: ISODate;
}

export type GroupReportKind = 'balance-sheet' | 'profit-loss' | 'trial-balance' | 'group-summary';

const TITLES: Record<GroupReportKind, string> = {
  'balance-sheet': 'Balance Sheet',
  'profit-loss': 'Profit & Loss A/c',
  'trial-balance': 'Trial Balance',
  'group-summary': 'Group Summary',
};

export function groupReportTitle(kind: GroupReportKind, p: GroupReportParams): string {
  if (kind === 'group-summary' && !p.groupName) return 'Select Group';
  return TITLES[kind];
}

/* ------------------------------------------------------------ context */

interface GroupCtx {
  groupId: string | null;
  groupName: string;
  /** Members shown (one when F4 picked a member). */
  members: Member[];
  /** All members of the group. */
  all: Member[];
}

/** The group being reported: params.groupId (kept across drill-downs), else the open company. */
function useGroup(params: GroupReportParams): GroupCtx {
  const app = useTally();
  const version = useStoreVersion();
  const [groupId] = useState(() => params.groupId ?? app.companyId);
  const rec = groupId ? app.store.get<'company'>(groupId) : undefined;
  const isGroup = isGroupCompany(rec);
  const all = useMemo(
    () => (isGroup && groupId ? groupMembers(app.store, groupId) : []),
    // Books are rebuilt per store version; the member list follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.store, groupId, isGroup, version],
  );
  const members = params.member ? all.filter((m) => m.id === params.member) : all;
  return { groupId: isGroup ? groupId : null, groupName: rec?.data.name ?? '', members, all };
}

function NotAGroup() {
  const nav = useNav();
  useButtons([{ key: 'F3', label: 'Company' }]);
  return (
    <div className="t-ct-form" data-testid="t-ct-not-group">
      <div className="t-ct-heading">Group Company reports</div>
      <div className="t-ct-note">
        The open company is not a Group Company. Create one with Alt+K → Create → R: Group Company, then open
        it (F3) to see the consolidated reports.
      </div>
      <button
        type="button"
        className="t-x-bar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => nav.push('company.group')}
      >
        Create Group Company
      </button>
    </div>
  );
}

const amt = (n: number | null | undefined) => (n ? formatAmount(n, { blankZero: true }) : '');
const dc = (n: number | null | undefined) => (n ? formatDrCr(n) : '');

/** Member columns + Total (no Total when one member is shown). */
function memberColumns(members: readonly Member[]): Column[] {
  const cols: Column[] = [{ key: 'name', label: 'Particulars' }];
  members.forEach((m, i) =>
    cols.push({ key: `m${i}`, label: <span title={m.name}>{m.name}</span>, width: 128, align: 'right' }),
  );
  if (members.length !== 1) cols.push({ key: 'total', label: 'Total', width: 138, align: 'right' });
  return cols;
}

function cellsOf(
  r: ConsRow,
  fmt: (n: number | null | undefined) => string,
  n: number,
): Record<string, string> {
  const cells: Record<string, string> = { name: r.name };
  r.values.forEach((v, i) => (cells[`m${i}`] = fmt(v)));
  if (n !== 1) cells.total = fmt(r.total);
  return cells;
}

/** Enter on a consolidated line: group → Group Summary; ledger → a member's Ledger Vouchers. */
function drill(
  app: TallyApp,
  nav: Nav,
  ctx: GroupCtx,
  r: ConsRow,
  period: { from: ISODate; to: ISODate },
  member?: string,
): (() => void) | undefined {
  const base = { groupId: ctx.groupId, from: period.from, to: period.to, ...(member ? { member } : {}) };
  if (r.kind === 'group' && r.group)
    return () => nav.push('group.group-summary', { ...base, groupName: r.group });
  if (r.kind === 'profit-loss') return () => nav.push('group.profit-loss', base);
  if (r.kind === 'ledger' && r.ledger) {
    const name = r.ledger;
    return () => {
      const has = membersWithLedger(ctx.members, name);
      const open = (memberId: string, ledgerId: string) =>
        nav.push('group.ledger', {
          groupId: ctx.groupId,
          memberId,
          ledgerId,
          from: period.from,
          to: period.to,
        });
      if (has.length === 1) return open(has[0]!.member.id, has[0]!.ledgerId);
      void pickFromList(app, {
        heading: `Ledger: ${name}`,
        listTitle: 'List of Member Companies',
        options: has.map((h) => ({ id: h.member.id, label: h.member.name })),
        testId: 't-ct-pick-member',
      }).then((id) => {
        const hit = id ? has.find((h) => h.member.id === id) : undefined;
        if (hit) open(hit.member.id, hit.ledgerId);
      });
    };
  }
  return undefined;
}

/* ------------------------------------------------------- shared frame */

function useMemberKey(ctx: GroupCtx, screen: string, params: GroupReportParams) {
  const app = useTally();
  const nav = useNav();
  return () => {
    void pickFromList(app, {
      heading: 'Show Member Company',
      company: ctx.groupName,
      listTitle: 'List of Member Companies',
      options: [
        { id: '__all__', label: 'All Members', special: true },
        ...ctx.all.map((m) => ({ id: m.id, label: m.name })),
      ],
      initialId: params.member ?? '__all__',
      testId: 't-ct-pick-member',
    }).then((id) => {
      if (!id) return;
      const next = {
        ...params,
        groupId: ctx.groupId ?? undefined,
        member: id === '__all__' ? undefined : id,
      };
      nav.replace(screen, next);
    });
  };
}

function ConsReport({
  screen,
  title,
  params,
  ctx,
  build,
  detailedDefault = false,
  testId,
}: {
  screen: string;
  title: string;
  params: GroupReportParams;
  ctx: GroupCtx;
  /** Rows (already flattened) and the totals row for the period. */
  build: (
    period: { from: ISODate; to: ISODate },
    detailed: boolean,
  ) => { rows: Row[]; totals: Record<string, string> | null; exportRows: (string | number | null)[][] };
  detailedDefault?: boolean;
  testId: string;
}) {
  const period = useAdvPeriod(params);
  const [detailed, setDetailed] = useState(detailedDefault);
  const pickMember = useMemberKey(ctx, screen, params);
  const { rows, totals, exportRows } = build({ from: period.from, to: period.to }, detailed);
  const columns = memberColumns(ctx.members);
  const member = params.member ? ctx.members[0]?.name : undefined;

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        pickMember();
        return true;
      case 'Alt+F1':
        setDetailed((d) => !d);
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Member', action: pickMember },
    { key: 'Alt+F1', label: detailed ? 'Condensed' : 'Detailed', action: () => setDetailed((d) => !d) },
    { key: 'Enter', label: 'Select', bar: 'bottom', disabled: !rows.some((r) => r.onEnter) },
  ]);
  useReportExport(() => ({
    title: `${title} — ${ctx.groupName}${member ? ` (${member})` : ''}`,
    subtitle: period.text,
    columns: [
      'Particulars',
      ...ctx.members.map((m) => m.name),
      ...(ctx.members.length !== 1 ? ['Total'] : []),
    ],
    rows: exportRows,
  }));

  return (
    <div className="t-ct-screen" data-testid={testId}>
      <div className="t-ct-context" data-testid="t-ct-context">
        <span>
          Group Company: <b>{ctx.groupName}</b>
          {member ? (
            <>
              {' '}
              · Member: <b data-testid="t-ct-member-name">{member}</b>
            </>
          ) : null}
        </span>
        <span>
          {period.text} · {ctx.members.length} member(s)
        </span>
      </div>
      {/* Narrow windows scroll the member columns sideways instead of clipping them. */}
      <div
        className="t-ct-scroll-x"
        style={
          {
            '--t-ct-min': columns.length > 4 ? `${150 + 110 * (columns.length - 1)}px` : '0px',
          } as CSSProperties
        }
      >
        <ReportTable
          columns={columns}
          rows={rows}
          totals={totals}
          headerTop={<ReportCaption company={ctx.groupName} period={period.text} />}
          emptyText="No member company has entries for this report."
          testId={`${testId}-table`}
        />
      </div>
    </div>
  );
}

function exportRow(r: ConsRow, n: number, signedDrCr = false): (string | number | null)[] {
  const pad = '  '.repeat(r.level);
  const vals = r.values.map((v) => (v === null ? null : v));
  const out: (string | number | null)[] = [`${pad}${r.name}`, ...vals];
  if (n !== 1) out.push(r.total);
  void signedDrCr;
  return out;
}

/* ----------------------------------------------------------- screens */

export function GroupBalanceSheet({ params }: ScreenProps<GroupReportParams>) {
  const app = useTally();
  const nav = useNav();
  const ctx = useGroup(params);
  if (!ctx.groupId) return <NotAGroup />;
  const n = ctx.members.length;
  return (
    <ConsReport
      screen="group.balance-sheet"
      title="Balance Sheet"
      params={params}
      ctx={ctx}
      testId="t-ct-group-bs"
      build={(p, detailed) => {
        const bs = consolidatedBalanceSheet(ctx.members, p.from, p.to);
        const rows: Row[] = [];
        const ex: (string | number | null)[][] = [];
        const section = (label: string, list: ConsRow[], totals: number[], grand: number, key: string) => {
          rows.push({ key: `h:${key}`, cells: { name: label }, className: 't-ct-section' });
          ex.push([label]);
          for (const r of flattenRows(list, detailed)) {
            rows.push({
              key: r.key,
              level: r.level,
              cells: cellsOf(r, amt, n),
              italic: r.level > 0,
              onEnter: drill(app, nav, ctx, r, p, params.member),
              selectable: true,
            });
            ex.push(exportRow(r, n));
          }
          const cells: Record<string, string> = { name: 'Total' };
          totals.forEach((t, i) => (cells[`m${i}`] = amt(t)));
          if (n !== 1) cells.total = amt(grand);
          rows.push({ key: `t:${key}`, cells, bold: true, ruleAbove: true });
          ex.push(['Total', ...totals, ...(n !== 1 ? [grand] : [])]);
        };
        section('Liabilities', bs.liabilities, bs.totalLiabilities, bs.grandLiabilities, 'l');
        section('Assets', bs.assets, bs.totalAssets, bs.grandAssets, 'a');
        return { rows, totals: null, exportRows: ex };
      }}
    />
  );
}

export function GroupProfitLoss({ params }: ScreenProps<GroupReportParams>) {
  const app = useTally();
  const nav = useNav();
  const ctx = useGroup(params);
  if (!ctx.groupId) return <NotAGroup />;
  const n = ctx.members.length;
  return (
    <ConsReport
      screen="group.profit-loss"
      title="Profit & Loss A/c"
      params={params}
      ctx={ctx}
      testId="t-ct-group-pl"
      build={(p, detailed) => {
        const pl = consolidatedProfitAndLoss(ctx.members, p.from, p.to);
        const rows: Row[] = [];
        const ex: (string | number | null)[][] = [];
        for (const r of flattenRows(pl.rows, detailed)) {
          const strong = r.kind === 'gross' || r.kind === 'net';
          rows.push({
            key: r.key,
            level: r.level,
            cells: cellsOf(r, amt, n),
            bold: strong,
            ruleAbove: strong,
            italic: r.level > 0,
            onEnter: drill(app, nav, ctx, r, p, params.member),
            selectable: true,
          });
          ex.push(exportRow(r, n));
        }
        return { rows, totals: null, exportRows: ex };
      }}
    />
  );
}

export function GroupTrialBalance({ params }: ScreenProps<GroupReportParams>) {
  const app = useTally();
  const nav = useNav();
  const ctx = useGroup(params);
  if (!ctx.groupId) return <NotAGroup />;
  const n = ctx.members.length;
  return (
    <ConsReport
      screen="group.trial-balance"
      title="Trial Balance"
      params={params}
      ctx={ctx}
      testId="t-ct-group-tb"
      build={(p, detailed) => {
        const tb = consolidatedTrialBalance(ctx.members, p.from, p.to);
        const rows: Row[] = [];
        const ex: (string | number | null)[][] = [];
        for (const r of flattenRows(tb.rows, detailed)) {
          rows.push({
            key: r.key,
            level: r.level,
            cells: cellsOf(r, dc, n),
            italic: r.level > 0,
            onEnter: drill(app, nav, ctx, r, p, params.member),
            selectable: true,
          });
          ex.push(exportRow(r, n));
        }
        const totals: Record<string, string> = { name: 'Grand Total' };
        tb.totalDebit.forEach((t, i) => (totals[`m${i}`] = amt(t)));
        if (n !== 1) totals.total = amt(tb.grandDebit);
        ex.push(['Grand Total', ...tb.totalDebit, ...(n !== 1 ? [tb.grandDebit] : [])]);
        return { rows, totals, exportRows: ex };
      }}
    />
  );
}

export function GroupGroupSummary({ params }: ScreenProps<GroupReportParams>) {
  const app = useTally();
  const nav = useNav();
  const ctx = useGroup(params);
  const names = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of ctx.all)
      for (const g of m.books.groups.values()) {
        const k = g.data.name.trim().toLowerCase();
        if (!seen.has(k)) seen.set(k, g.data.name);
      }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [ctx.all]);
  if (!ctx.groupId) return <NotAGroup />;
  if (!params.groupName) {
    return (
      <PickMaster
        label="Name of Group"
        title="List of Groups"
        options={names.map((name) => ({ id: name, label: name }))}
        onPick={(name) =>
          nav.replace('group.group-summary', { ...params, groupId: ctx.groupId, groupName: name })
        }
        testId="t-ct-pick-group"
      />
    );
  }
  const n = ctx.members.length;
  const groupName = params.groupName;
  return (
    <ConsReport
      screen="group.group-summary"
      title={`Group Summary: ${groupName}`}
      params={params}
      ctx={ctx}
      testId="t-ct-group-gs"
      build={(p, detailed) => {
        const gs = consolidatedGroupSummary(ctx.members, groupName, p.from, p.to);
        const rows: Row[] = [{ key: 'h:g', cells: { name: groupName }, className: 't-ct-section' }];
        const ex: (string | number | null)[][] = [[groupName]];
        for (const r of flattenRows(gs.rows, detailed)) {
          rows.push({
            key: r.key,
            level: r.level + 1,
            cells: cellsOf(r, dc, n),
            italic: r.level > 0,
            onEnter: drill(app, nav, ctx, r, p, params.member),
            selectable: true,
          });
          ex.push(exportRow({ ...r, level: r.level + 1 }, n));
        }
        const totals: Record<string, string> = { name: 'Grand Total' };
        gs.totals.forEach((t, i) => (totals[`m${i}`] = dc(t)));
        if (n !== 1) totals.total = dc(gs.total);
        ex.push(['Grand Total', ...gs.totals, ...(n !== 1 ? [gs.total] : [])]);
        return { rows, totals, exportRows: ex };
      }}
    />
  );
}

/* ------------------------------------------------- member Ledger Vouchers */

export interface MemberLedgerParams {
  groupId?: string;
  memberId?: string;
  ledgerId?: string;
  from?: ISODate;
  to?: ISODate;
}

export function MemberLedger({ params }: ScreenProps<MemberLedgerParams>) {
  const app = useTally();
  const nav = useNav();
  const ctx = useGroup(params);
  const period = useAdvPeriod(params);
  const member = ctx.all.find((m) => m.id === params.memberId);
  const books = member?.books;
  const ledger = books && params.ledgerId ? books.ledgers.get(params.ledgerId) : undefined;
  // ledgerVouchers is memoised per Books (reports-financial/model).
  const list = books && ledger ? ledgerVouchers(books, ledger.id, period.from, period.to) : null;

  const openVoucher = async (voucherId: string) => {
    if (!member) return;
    const yes = await app.confirm(`Open "${member.name}" to display this voucher?`);
    if (!yes) return;
    app.selectCompany(member.id);
    nav.push('voucher.entry', { voucherId });
  };

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'Enter', label: 'Display', bar: 'bottom', disabled: !list?.lines.length },
  ]);
  useReportExport(() => ({
    title: `Ledger: ${ledger?.data.name ?? ''} — ${member?.name ?? ''}`,
    subtitle: period.text,
    columns: ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit', 'Credit'],
    rows: [
      [
        '',
        'Opening Balance',
        '',
        '',
        list && list.opening > 0 ? list.opening : null,
        list && list.opening < 0 ? -list.opening : null,
      ],
      ...(list?.lines ?? []).map((l) => [
        formatDate(l.date),
        l.particulars,
        l.vchType,
        l.vchNo,
        l.debit || null,
        l.credit || null,
      ]),
      [
        '',
        'Closing Balance',
        '',
        '',
        list && list.closing > 0 ? list.closing : null,
        list && list.closing < 0 ? -list.closing : null,
      ],
    ],
  }));

  if (!ctx.groupId) return <NotAGroup />;
  if (!member || !ledger || !list)
    return <div className="t-missing">Ledger not found in the member company.</div>;

  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 80 },
    { key: 'name', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 100 },
    { key: 'no', label: 'Vch No.', width: 70 },
    { key: 'dr', label: 'Debit', width: 120, align: 'right' },
    { key: 'cr', label: 'Credit', width: 120, align: 'right' },
  ];
  const side = (n: number) => ({ dr: n > 0 ? amt(n) : '', cr: n < 0 ? amt(-n) : '' });
  const rows: Row[] = [
    { key: 'open', cells: { name: 'Opening Balance', ...side(list.opening) }, italic: true },
    ...list.lines.map((l) => ({
      key: l.key,
      cells: {
        date: formatDate(l.date),
        name: l.particulars,
        type: l.vchType,
        no: l.vchNo,
        dr: amt(l.debit),
        cr: amt(l.credit),
      },
      onEnter: () => void openVoucher(l.voucherId),
    })),
    {
      key: 'cur',
      cells: { name: 'Current Total', dr: amt(list.debit), cr: amt(list.credit) },
      ruleAbove: true,
      bold: true,
    },
  ];
  return (
    <div className="t-ct-screen" data-testid="t-ct-member-ledger">
      <div className="t-ct-context">
        <span>
          Ledger: <b data-testid="t-ct-ledger-name">{ledger.data.name}</b> · Member: <b>{member.name}</b>
        </span>
        <span>Group: {ctx.groupName}</span>
      </div>
      <ReportTable
        columns={columns}
        rows={rows}
        totals={{ name: <b>Closing Balance</b>, ...side(list.closing) }}
        headerTop={<ReportCaption company={member.name} period={period.text} />}
        testId="t-ct-member-ledger-table"
      />
    </div>
  );
}
