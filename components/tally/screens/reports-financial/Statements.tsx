'use client';

/**
 * Balance Sheet (horizontal Liabilities | Assets, or vertical Sources / Application
 * of Funds) and Profit & Loss A/c (Trading part with Gross Profit c/o – b/f, then
 * the Indirect part with Nett Profit). Alt+F1 toggles Detailed / Condensed, Shift+Enter
 * expands one line, Enter drills down.
 */
import { Fragment, useMemo, useRef, useState } from 'react';
import { addDays, formatDate, formatPeriod } from '@/lib/tally/format';
import type { Line } from '@/lib/tally/engine/statements';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { columnWidth } from '../../ui/Report';
import { handleMarkKey } from '../tools/marks';
import { cachedBalanceSheet, cachedProfitAndLoss } from './model';
import {
  amt,
  configure,
  financialViews,
  Spaced,
  useChangeView,
  useCursor,
  useKeySet,
  useReportPeriod,
  type CursorSide,
} from './shared';

/** Vertical Balance Sheet: name | child amounts | group amounts (scales with the window). */
const V_TEMPLATE = `minmax(0,1fr) ${columnWidth(160)} ${columnWidth(160)}`;

/* ------------------------------------------------------------ side lines -- */

export interface SideLine {
  key: string;
  name: string;
  sub?: string;
  main?: string;
  /** Bold name. */
  bold?: boolean;
  /** Bold amount in the main column (groups in detailed mode, c/o – b/f lines). */
  boldMain?: boolean;
  italic?: boolean;
  level: number;
  focus: boolean;
  underlineSub?: boolean;
  /** The engine line (for drill-down). */
  line?: Line;
  parent?: Line;
}

export interface Part {
  left: SideLine[];
  right: SideLine[];
  /** Sub-total row under the part (Trading part of the P&L). */
  subtotal?: { left: string; right: string };
}

function flatten(
  prefix: string,
  lines: Line[],
  isOpen: (key: string) => boolean,
  hidden: ReadonlySet<string>,
  detailed: boolean,
): SideLine[] {
  const out: SideLine[] = [];
  for (const l of lines) {
    const key = `${prefix}${l.key}`;
    if (hidden.has(key)) continue;
    const special = l.kind === 'gross' || l.kind === 'net';
    out.push({
      key,
      name: l.name,
      main: amt(l.display),
      bold: true,
      boldMain: detailed || special,
      italic: special,
      level: 0,
      focus: true,
      line: l,
    });
    const always = l.kind === 'profit-loss';
    const kids = (l.children ?? []).filter((c) => always || c.display || c.signed);
    if (kids.length && (always || isOpen(key))) {
      kids.forEach((c, i) => {
        const ck = `${prefix}${l.key}/${c.key}`;
        if (hidden.has(ck)) return;
        out.push({
          key: ck,
          name: c.name,
          sub: amt(c.display),
          italic: c.kind !== 'group',
          level: 1,
          focus: true,
          underlineSub: i === kids.length - 1,
          line: c,
          parent: l,
        });
      });
    }
  }
  return out;
}

function sidesOf(parts: Part[]): { keys: string[]; sides: CursorSide[]; byKey: Map<string, SideLine> } {
  const left: CursorSide = { keys: [], row: new Map() };
  const right: CursorSide = { keys: [], row: new Map() };
  const byKey = new Map<string, SideLine>();
  let row = 0;
  for (const p of parts) {
    const n = Math.max(p.left.length, p.right.length);
    for (let i = 0; i < n; i++) {
      const l = p.left[i];
      const r = p.right[i];
      if (l?.focus) {
        left.keys.push(l.key);
        left.row.set(l.key, row);
      }
      if (r?.focus) {
        right.keys.push(r.key);
        right.row.set(r.key, row);
      }
      if (l) byKey.set(l.key, l);
      if (r) byKey.set(r.key, r);
      row++;
    }
    if (p.subtotal) row++;
  }
  return { keys: [...left.keys, ...right.keys], sides: [left, right], byKey };
}

function HalfRow({
  l,
  active,
  marked = false,
  onClick,
  onOpen,
}: {
  l?: SideLine;
  active: boolean;
  /** Selected with Space (tools). */
  marked?: boolean;
  onClick?: () => void;
  onOpen?: () => void;
}) {
  if (!l) return <div className="t-fin-halfrow" />;
  return (
    <div
      className={`t-fin-halfrow ${active ? 'is-active' : ''} ${marked ? 'is-marked' : ''} ${l.focus ? 'is-link' : ''} ${l.italic ? 't-fin-i' : ''}`}
      data-row={l.key}
      onClick={onClick}
      onDoubleClick={onOpen}
    >
      <div
        style={{ paddingLeft: `calc(var(--t-cell-pad, 6px) + ${l.level} * var(--t-indent, 18px))` }}
        className={l.bold ? 't-fin-b' : undefined}
      >
        {l.name}
      </div>
      <div className={`t-fin-num ${l.underlineSub ? 't-fin-underline' : ''}`}>
        {l.sub ? <span>{l.sub}</span> : null}
      </div>
      <div className={`t-fin-num ${l.boldMain ? 't-fin-b' : ''}`}>{l.main}</div>
    </div>
  );
}

/** Horizontal two-sided statement body + footer, shared by the Balance Sheet and the P&L. */
export function TwoSided({
  parts,
  heads,
  caption,
  totals,
  onEnter,
  hidden,
  onHide,
  onToggle,
  extraKeys,
  testId,
  marked,
}: {
  parts: Part[];
  heads: [string, string];
  caption: string;
  /** Footer totals; null → no footer (Ratio Analysis). */
  totals: [string, string] | null;
  onEnter: (l: SideLine) => void;
  hidden?: ReturnType<typeof useKeySet>;
  onHide?: (key: string) => void;
  onToggle?: (key: string) => void;
  extraKeys: (combo: string) => boolean;
  testId: string;
  /** Space line selection (tools); Ctrl+R then hides every selected line. */
  marked?: ReturnType<typeof useKeySet>;
}) {
  const app = useTally();
  const bodyRef = useRef<HTMLDivElement>(null);
  const { keys, sides, byKey } = useMemo(() => sidesOf(parts), [parts]);
  const cur = useCursor({
    keys,
    sides,
    bodyRef,
    onEnter: (k) => {
      const l = byKey.get(k);
      if (l) onEnter(l);
    },
    onKey: (combo, key) => {
      if (marked && handleMarkKey(combo, key, keys, marked, cur.setCursor, onHide)) return true;
      if (combo === 'Shift+Enter' && key && onToggle) {
        onToggle(key);
        return true;
      }
      if (combo === 'Ctrl+R' && key && onHide) {
        const i = keys.indexOf(key);
        cur.setCursor(keys[i + 1] ?? keys[i - 1] ?? null);
        onHide(key);
        return true;
      }
      if (combo === 'Ctrl+U' && hidden) {
        hidden.popLast();
        return true;
      }
      if (combo === 'Alt+U' && hidden) {
        hidden.clear();
        return true;
      }
      return extraKeys(combo);
    },
  });
  const company = app.company?.data.name ?? '';
  return (
    <div className="t-fin" data-testid={testId}>
      <div className="t-fin-thead">
        {heads.map((h, i) => (
          <div key={i}>
            <Spaced>{h}</Spaced>
            <span className="t-fin-thead-right">
              <span className="t-fin-hcompany">{company}</span>
              <br />
              <span className="t-fin-hperiod">{caption}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="t-fin-tbody" ref={bodyRef} role="grid">
        <div className="t-fin-gap">
          <div />
          <div />
        </div>
        {parts.map((p, pi) => {
          const n = Math.max(p.left.length, p.right.length);
          const rows = [];
          for (let i = 0; i < n; i++) {
            const l = p.left[i];
            const r = p.right[i];
            rows.push(
              <div className="t-fin-pair" key={`${pi}-${i}`} role="row">
                <HalfRow
                  l={l}
                  active={Boolean(l && l.key === cur.cursor)}
                  marked={Boolean(l && marked?.set.has(l.key))}
                  onClick={() => l?.focus && cur.setCursor(l.key)}
                  onOpen={() => l && onEnter(l)}
                />
                <HalfRow
                  l={r}
                  active={Boolean(r && r.key === cur.cursor)}
                  marked={Boolean(r && marked?.set.has(r.key))}
                  onClick={() => r?.focus && cur.setCursor(r.key)}
                  onOpen={() => r && onEnter(r)}
                />
              </div>,
            );
          }
          return (
            <Fragment key={pi}>
              {rows}
              {p.subtotal ? (
                <div className="t-fin-pair">
                  <div className="t-fin-halfrow t-fin-rule-top t-fin-b">
                    <div />
                    <div />
                    <div className="t-fin-num">{p.subtotal.left}</div>
                  </div>
                  <div className="t-fin-halfrow t-fin-rule-top t-fin-b">
                    <div />
                    <div />
                    <div className="t-fin-num">{p.subtotal.right}</div>
                  </div>
                </div>
              ) : null}
            </Fragment>
          );
        })}
      </div>
      {totals ? (
        <div className="t-fin-tfoot" data-testid={`${testId}-total`}>
          <div>
            <Spaced>Total</Spaced>
            <span data-testid={`${testId}-total-left`}>{totals[0]}</span>
          </div>
          <div>
            <Spaced>Total</Spaced>
            <span data-testid={`${testId}-total-right`}>{totals[1]}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------- balance sheet -- */

export function BalanceSheetScreen({
  params,
}: ScreenProps<{ from?: string; to?: string; vertical?: boolean }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [cfg, setCfg] = useState(() => ({
    vertical: params.vertical ?? Boolean(app.company?.data.config.verticalStatements),
    detailed: false,
  }));
  const toggled = useKeySet();
  const hidden = useKeySet();
  const marked = useKeySet();
  const bs = cachedBalanceSheet(books, from, to);
  const asAt = `as at ${formatDate(to)}`;
  const detailed = cfg.detailed;
  const { left, right, parts } = useMemo(() => {
    const isOpen = (key: string) => (detailed ? !toggled.set.has(key) : toggled.set.has(key));
    const l = flatten('L:', bs.liabilities, isOpen, hidden.set, detailed);
    const r = flatten('R:', bs.assets, isOpen, hidden.set, detailed);
    return { left: l, right: r, parts: [{ left: l, right: r }] as Part[] };
  }, [bs, detailed, toggled.set, hidden.set]);

  const changeView = useChangeView([
    ...financialViews(from, to),
    {
      label: cfg.vertical ? 'Horizontal Balance Sheet' : 'Vertical Balance Sheet',
      group: 'View',
      screen: 'report.balance-sheet',
      params: { from, to, vertical: !cfg.vertical },
    },
  ]);

  const drill = (l: SideLine) => {
    const line = l.line;
    if (!line) return;
    if (line.kind === 'group' && line.refId)
      nav.push('report.group-summary', { groupId: line.refId, from, to, stock: 'closing' });
    else if (line.kind === 'ledger' && line.refId)
      nav.push('report.ledger-vouchers', { ledgerId: line.refId, from, to });
    else if (line.kind === 'stock') nav.push('report.stock-summary', { date: to, from, to });
    else if (line.key === 'pl-open') {
      if (from > books.booksFrom)
        nav.push('report.profit-loss', { from: books.booksFrom, to: addDays(from, -1) });
    } else if (line.kind === 'profit-loss') nav.push('report.profit-loss', { from, to });
  };

  const keys = (combo: string): boolean => {
    switch (combo) {
      case 'F2':
      case 'Alt+F2':
        period.change();
        return true;
      case 'Alt+F1':
      case 'Alt+F5':
        setCfg((c) => ({ ...c, detailed: !c.detailed }));
        toggled.clear();
        return true;
      case 'Ctrl+H':
        changeView();
        return true;
      case 'Ctrl+B':
        // Basis of Values (tools): how the values are presented.
        void configure(
          app,
          'Basis of Values',
          [
            { key: 'detailed', label: 'Show in Detailed format' },
            { key: 'vertical', label: 'Show Vertical Balance Sheet' },
          ],
          cfg,
        ).then((v) => v && setCfg(v));
        return true;
      case 'F12':
        void configure(
          app,
          'Configuration: Balance Sheet',
          [
            { key: 'detailed', label: 'Show in Detailed format' },
            { key: 'vertical', label: 'Show Vertical Balance Sheet' },
          ],
          cfg,
        ).then((v) => v && setCfg(v));
        return true;
    }
    return false;
  };

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+F1', label: cfg.detailed ? 'Condensed' : 'Detailed' },
    { key: 'Ctrl+B', label: 'Basis of Values' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: '-', label: '' },
    { key: 'Ctrl+R', label: 'Remove Line' },
    { key: 'Ctrl+U', label: 'Restore Line', disabled: hidden.set.size === 0 },
    { key: 'Alt+U', label: 'Restore All', disabled: hidden.set.size === 0 },
    { key: '-', label: '' },
    { key: 'F12', label: 'Configure' },
    { key: 'Space', label: 'Select', bar: 'bottom' },
  ]);

  useReportExport(() => {
    const rows: (string | number | null)[][] = [];
    if (cfg.vertical) {
      rows.push(['Sources of Funds', null, null]);
      for (const l of left)
        rows.push([
          `${l.level ? '   ' : ''}${l.name}`,
          l.line && l.level ? l.line.display : null,
          l.line && !l.level ? l.line.display : null,
        ]);
      rows.push(['Total', null, bs.totalLiabilities]);
      rows.push(['Application of Funds', null, null]);
      for (const l of right)
        rows.push([
          `${l.level ? '   ' : ''}${l.name}`,
          l.line && l.level ? l.line.display : null,
          l.line && !l.level ? l.line.display : null,
        ]);
      rows.push(['Total', null, bs.totalAssets]);
      return { title: 'Balance Sheet', subtitle: asAt, columns: ['Particulars', '', 'Amount'], rows };
    }
    const n = Math.max(left.length, right.length);
    for (let i = 0; i < n; i++) {
      const l = left[i];
      const r = right[i];
      rows.push([
        l ? `${l.level ? '   ' : ''}${l.name}` : '',
        l?.line ? l.line.display : null,
        r ? `${r.level ? '   ' : ''}${r.name}` : '',
        r?.line ? r.line.display : null,
      ]);
    }
    rows.push(['Total', bs.totalLiabilities, 'Total', bs.totalAssets]);
    return {
      title: 'Balance Sheet',
      subtitle: asAt,
      columns: ['Liabilities', 'Amount', 'Assets', 'Amount'],
      rows,
    };
  });

  if (cfg.vertical) {
    return (
      <VerticalStatement
        heads={['Sources of Funds:', 'Application of Funds:']}
        sides={[left, right]}
        totals={[amt(bs.totalLiabilities), amt(bs.totalAssets)]}
        caption={asAt}
        onEnter={drill}
        onToggle={(k) => toggled.toggle(k)}
        onHide={(k) => hidden.add(k)}
        hidden={hidden}
        extraKeys={keys}
        testId="t-balance-sheet"
        marked={marked}
      />
    );
  }

  return (
    <TwoSided
      parts={parts}
      heads={['Liabilities', 'Assets']}
      caption={asAt}
      totals={[amt(bs.totalLiabilities), amt(bs.totalAssets)]}
      onEnter={drill}
      hidden={hidden}
      onHide={(k) => hidden.add(k)}
      onToggle={(k) => toggled.toggle(k)}
      extraKeys={keys}
      testId="t-balance-sheet"
      marked={marked}
    />
  );
}

/** Vertical statement: "Sources of Funds:" then "Application of Funds:" (or the vertical P&L). */
function VerticalStatement({
  heads,
  sides,
  totals,
  caption,
  onEnter,
  onToggle,
  onHide,
  hidden,
  extraKeys,
  testId,
  marked,
}: {
  heads: [string, string];
  sides: [SideLine[], SideLine[]];
  totals: [string, string];
  caption: string;
  onEnter: (l: SideLine) => void;
  onToggle: (key: string) => void;
  onHide: (key: string) => void;
  hidden: ReturnType<typeof useKeySet>;
  extraKeys: (combo: string) => boolean;
  testId: string;
  marked?: ReturnType<typeof useKeySet>;
}) {
  const app = useTally();
  const bodyRef = useRef<HTMLDivElement>(null);
  const keys = useMemo(() => [...sides[0], ...sides[1]].filter((l) => l.focus).map((l) => l.key), [sides]);
  const byKey = useMemo(() => new Map([...sides[0], ...sides[1]].map((l) => [l.key, l])), [sides]);
  const cur = useCursor({
    keys,
    bodyRef,
    onEnter: (k) => {
      const l = byKey.get(k);
      if (l) onEnter(l);
    },
    onKey: (combo, key) => {
      if (marked && handleMarkKey(combo, key, keys, marked, cur.setCursor, onHide)) return true;
      if (combo === 'Shift+Enter' && key) {
        onToggle(key);
        return true;
      }
      if (combo === 'Ctrl+R' && key) {
        const i = keys.indexOf(key);
        cur.setCursor(keys[i + 1] ?? keys[i - 1] ?? null);
        onHide(key);
        return true;
      }
      if (combo === 'Ctrl+U') {
        hidden.popLast();
        return true;
      }
      if (combo === 'Alt+U') {
        hidden.clear();
        return true;
      }
      return extraKeys(combo);
    },
  });
  return (
    <div className="t-fin" data-testid={testId}>
      <div className="t-fin-head" style={{ gridTemplateColumns: `minmax(0,1fr) ${columnWidth(280)}` }}>
        <div className="t-fin-caption" />
        <div className="t-fin-hblock">
          <div className="t-fin-hcompany">{app.company?.data.name ?? ''}</div>
          <div className="t-fin-hperiod">{caption}</div>
        </div>
      </div>
      <div className="t-fin-body" ref={bodyRef} role="grid">
        {sides.map((side, si) => (
          <Fragment key={si}>
            <div className="t-fin-vhead">{heads[si]}</div>
            {side.map((l) => (
              <div
                key={l.key}
                data-row={l.key}
                className={`t-fin-halfrow ${l.key === cur.cursor ? 'is-active' : ''} ${marked?.set.has(l.key) ? 'is-marked' : ''} is-link ${l.bold ? 't-fin-b' : ''} ${l.italic ? 't-fin-i' : ''}`}
                style={{ gridTemplateColumns: V_TEMPLATE }}
                onClick={() => cur.setCursor(l.key)}
                onDoubleClick={() => onEnter(l)}
              >
                <div
                  style={{ paddingLeft: `calc(var(--t-cell-pad, 6px) + ${l.level} * var(--t-indent, 18px))` }}
                >
                  {l.name}
                </div>
                <div className={`t-fin-num ${l.underlineSub ? 't-fin-underline' : ''}`}>
                  {l.sub ? <span>{l.sub}</span> : null}
                </div>
                <div className="t-fin-num">{l.main}</div>
              </div>
            ))}
            <div className="t-fin-halfrow t-fin-b t-fin-rule-top" style={{ gridTemplateColumns: V_TEMPLATE }}>
              <div style={{ paddingLeft: 'calc(var(--t-u, 0.711px) * 26)' }}>
                <span className="t-fin-spaced">Total</span>
              </div>
              <div />
              <div className="t-fin-num" data-testid={`${testId}-vtotal-${si}`}>
                {totals[si]}
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ profit & loss -- */

export function ProfitLossScreen({ params }: ScreenProps<{ from?: string; to?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [cfg, setCfg] = useState({ detailed: false });
  const toggled = useKeySet();
  const hidden = useKeySet();
  const marked = useKeySet();
  const pl = cachedProfitAndLoss(books, from, to);
  const caption = from === to ? `For ${formatDate(from)}` : formatPeriod(from, to);
  const detailed = cfg.detailed;
  const parts: Part[] = useMemo(() => {
    const isOpen = (key: string) => (detailed ? !toggled.set.has(key) : toggled.set.has(key));
    const out: Part[] = [];
    if (pl.tradingDr.length + pl.tradingCr.length > 0) {
      out.push({
        left: flatten('TL:', pl.tradingDr, isOpen, hidden.set, detailed),
        right: flatten('TR:', pl.tradingCr, isOpen, hidden.set, detailed),
        subtotal: { left: amt(pl.tradingTotal), right: amt(pl.tradingTotal) },
      });
    }
    out.push({
      left: flatten('PL:', pl.plDr, isOpen, hidden.set, detailed),
      right: flatten('PR:', pl.plCr, isOpen, hidden.set, detailed),
    });
    return out;
  }, [pl, detailed, toggled.set, hidden.set]);

  const changeView = useChangeView(financialViews(from, to));

  const drill = (l: SideLine) => {
    const line = l.line;
    if (!line) return;
    if (line.kind === 'group' && line.refId)
      nav.push('report.group-summary', { groupId: line.refId, from, to });
    else if (line.kind === 'ledger' && line.refId)
      nav.push('report.ledger-vouchers', { ledgerId: line.refId, from, to });
    else if (line.kind === 'stock') {
      const date = line.key === 'opening-stock' ? addDays(from, -1) : to;
      nav.push('report.stock-summary', { date, from: line.key === 'opening-stock' ? date : from, to: date });
    }
  };

  const keys = (combo: string): boolean => {
    switch (combo) {
      case 'F2':
      case 'Alt+F2':
        period.change();
        return true;
      case 'Alt+F1':
      case 'Alt+F5':
        setCfg((c) => ({ ...c, detailed: !c.detailed }));
        toggled.clear();
        return true;
      case 'Ctrl+H':
        changeView();
        return true;
      case 'Ctrl+B':
        // Basis of Values (tools).
        void configure(
          app,
          'Basis of Values',
          [{ key: 'detailed', label: 'Show in Detailed format' }],
          cfg,
        ).then((v) => v && setCfg(v));
        return true;
      case 'F12':
        void configure(
          app,
          'Configuration: Profit & Loss A/c',
          [{ key: 'detailed', label: 'Show in Detailed format' }],
          cfg,
        ).then((v) => v && setCfg(v));
        return true;
    }
    return false;
  };

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+F1', label: cfg.detailed ? 'Condensed' : 'Detailed' },
    { key: 'Ctrl+B', label: 'Basis of Values' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: '-', label: '' },
    { key: 'Ctrl+R', label: 'Remove Line' },
    { key: 'Ctrl+U', label: 'Restore Line', disabled: hidden.set.size === 0 },
    { key: 'Alt+U', label: 'Restore All', disabled: hidden.set.size === 0 },
    { key: '-', label: '' },
    { key: 'F12', label: 'Configure' },
    { key: 'Space', label: 'Select', bar: 'bottom' },
  ]);

  useReportExport(() => {
    const rows: (string | number | null)[][] = [];
    for (const p of parts) {
      const n = Math.max(p.left.length, p.right.length);
      for (let i = 0; i < n; i++) {
        const l = p.left[i];
        const r = p.right[i];
        rows.push([
          l ? `${l.level ? '   ' : ''}${l.name}` : '',
          l?.line ? l.line.display : null,
          r ? `${r.level ? '   ' : ''}${r.name}` : '',
          r?.line ? r.line.display : null,
        ]);
      }
      if (p.subtotal) rows.push(['', pl.tradingTotal, '', pl.tradingTotal]);
    }
    rows.push(['Total', pl.plTotal, 'Total', pl.plTotal]);
    return {
      title: 'Profit & Loss A/c',
      subtitle: caption,
      columns: ['Particulars', 'Amount', 'Particulars', 'Amount'],
      rows,
    };
  });

  return (
    <TwoSided
      parts={parts}
      heads={['Particulars', 'Particulars']}
      caption={caption}
      totals={[amt(pl.plTotal), amt(pl.plTotal)]}
      onEnter={drill}
      hidden={hidden}
      onHide={(k) => hidden.add(k)}
      onToggle={(k) => toggled.toggle(k)}
      extraKeys={keys}
      testId="t-profit-loss"
      marked={marked}
    />
  );
}
