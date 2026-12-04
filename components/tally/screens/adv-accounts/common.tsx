'use client';

/**
 * Shared pieces of the adv-accounts screens: the feature gate (F11), the report
 * period (F2 / Alt+F2 / + / −), the company / period caption, amount helpers,
 * the small report menus and "Name of …" pick screens.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { formatAmount, formatDrCr, formatPeriod } from '@/lib/tally/format';
import type { CompanyFeatures, ISODate } from '@/lib/tally/types';
import { useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import { MenuPanel, type MenuItem } from '../../ui/MenuPanel';
import { ReportCaption } from '../../ui/Report';
import { usePeriodKeys } from '../reports-books/common';
import './adv-accounts.css';

/* ------------------------------------------------------------ feature gate */

export const FEATURE_LABELS: Partial<Record<keyof CompanyFeatures, string>> = {
  costCentres: 'Enable Cost Centres',
  budgets: 'Maintain Budgets and Scenarios',
  interest: 'Enable Interest Calculation',
};

export function useFeatureOn(feature: keyof CompanyFeatures): boolean {
  const app = useTally();
  return Boolean(app.company?.data.features[feature]);
}

/** Shown in place of a report whose company feature is off: offers F11 (Company Features). */
export function FeatureOff({ title, feature }: { title: string; feature: keyof CompanyFeatures }) {
  const nav = useNav();
  useButtons([
    { key: 'F3', label: 'Company' },
    { key: 'F11', label: 'Features' },
  ]);
  useKeys((k) => {
    if (k.combo === 'Enter') {
      nav.push('features');
      return true;
    }
    return false;
  });
  return (
    <div className="t-aa-screen" data-testid="t-aa-feature-off">
      <div className="t-aa-off" role="alert">
        <div className="t-aa-off-title">{title}</div>
        <div>
          {title} is not enabled for this company. Set <b>{FEATURE_LABELS[feature] ?? feature}</b> to{' '}
          <b>Yes</b> in Company Features.
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => nav.push('features')}
          data-testid="t-aa-open-features"
        >
          <b>F11:</b> Company Features
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- period */

export interface AdvPeriod {
  from: ISODate;
  to: ISODate;
  set(p: { from: ISODate; to: ISODate }): void;
  text: string;
}

/** Report period from the params, else `fallback`, else the company's current period. F2 / Alt+F2 / + / − change it. */
export function useAdvPeriod(
  params: { from?: unknown; to?: unknown },
  fallback?: { from: ISODate; to: ISODate } | null,
): AdvPeriod {
  const app = useTally();
  const [p, setP] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: typeof params.from === 'string' ? params.from : (fallback?.from ?? app.period.from),
    to: typeof params.to === 'string' ? params.to : (fallback?.to ?? app.period.to),
  }));
  usePeriodKeys(p, setP, 'period');
  return { from: p.from, to: p.to, set: setP, text: formatPeriod(p.from, p.to) };
}

/** Company name / period block over the amount columns (SPEC §2.9). */
export function Caption({ period, sub }: { period: string; sub?: string }) {
  const app = useTally();
  return <ReportCaption company={app.company?.data.name ?? ''} period={period} sub={sub} />;
}

/** "Cost Centre: Factory ……… 1-Apr-26 to 31-Mar-27" line above a report. */
export function ContextBar({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="t-aa-context" data-testid="t-aa-context">
      <span>{left}</span>
      {right ? <span>{right}</span> : null}
    </div>
  );
}

/* --------------------------------------------------------------- amounts */

/** Positive amount, blank for zero. */
export function amt(n: number | null | undefined): string {
  return n ? formatAmount(n, { blankZero: true }) : '';
}

/** "1,000.00 Dr" / "500.00 Cr", blank for zero. */
export function dc(n: number | null | undefined): string {
  return n ? formatDrCr(n) : '';
}

/** Letter-spaced "Grand Total". */
export function GrandTotal({ label = 'Grand Total' }: { label?: string }) {
  return <span className="t-spaced">{label}</span>;
}

/* ------------------------------------------------------------------ menus */

/** A Display More Reports style menu (Cost Centres, Interest Calculations …). */
export function ReportMenu({ title, items, testId }: { title: string; items: MenuItem[]; testId: string }) {
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  return (
    <div className="t-rb-menu-wrap" data-testid={testId}>
      <MenuPanel title={title} items={items} testId={`${testId}-menu`} />
    </div>
  );
}

/* -------------------------------------------------------------- pickers */

/**
 * "Name of Ledger" + List of … screen shown when a report needs a master first.
 * Typing filters, Up/Down move, Enter picks, Alt+C creates (when `createScreen`), Esc goes back.
 */
export function PickMaster({
  label,
  title,
  options,
  onPick,
  createScreen,
  emptyText,
  testId,
}: {
  label: string;
  title: string;
  options: ListOption[];
  onPick: (id: string) => void;
  createScreen?: string;
  emptyText?: string;
  testId?: string;
}) {
  const nav = useNav();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const filtered = useMemo(() => filterOptions(options, query).filter((o) => !o.header), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;
  const create = createScreen ? () => nav.push(createScreen) : undefined;
  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    const go = (n: number) =>
      setHighlight(filtered[Math.max(0, Math.min(filtered.length - 1, n))]?.id ?? null);
    switch (k.combo) {
      case 'Up':
        go(idx - 1);
        return true;
      case 'Down':
        go(idx + 1);
        return true;
      case 'PageDown':
        go(idx + 15);
        return true;
      case 'PageUp':
        go(idx - 15);
        return true;
      case 'Home':
        go(0);
        return true;
      case 'End':
        go(filtered.length - 1);
        return true;
      case 'Enter':
      case 'Ctrl+A':
        if (current) onPick(current.id);
        return true;
      case 'Alt+C':
        if (create) {
          create();
          return true;
        }
        return false;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        setHighlight(null);
        return true;
      case 'Space':
        if (k.inInput) return false;
        setQuery((q) => (q ? `${q} ` : q));
        setHighlight(null);
        return true;
      case 'Esc':
        if (query) {
          setQuery('');
          setHighlight(null);
          return true;
        }
        return false;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    ...(create
      ? [
          { key: '-', label: '' },
          { key: 'Alt+C', label: 'Create Master' },
        ]
      : []),
  ]);
  return (
    <div className="t-pick t-rb-picker" data-testid={testId ?? 't-aa-pick'}>
      <div className="t-pick-prompt">
        <span className="t-label">{label}</span>
        <span className="t-colon">:</span>
        <span className="t-pick-query" data-testid="t-aa-pick-query">
          {query}
        </span>
        <span className="t-caret" />
      </div>
      {options.length === 0 && emptyText ? <div className="t-aa-empty">{emptyText}</div> : null}
      <ListPopup
        title={title}
        options={filtered.slice(0, 500)}
        highlightId={current?.id ?? null}
        onPick={onPick}
        onHover={setHighlight}
        createLabel={create ? 'Create' : undefined}
        onCreate={create}
      />
    </div>
  );
}
