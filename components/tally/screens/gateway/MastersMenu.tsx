'use client';

/**
 * "List of Masters" behind Gateway → Create / Alter / Chart of Accounts (the
 * searchable selection list of §3.5),
 * and the generic master picker (Alter → Ledger → "List of Ledgers").
 *
 * Screen ids per master kind (implemented in the masters / inventory-masters areas):
 *   <kind>.create            new master form
 *   <kind>.alter  {id}       alteration form (Alt+D deletes)
 *   <kind>.display {id}      read-only view (optional — falls back to alter)
 *   <kind>.list              Chart of Accounts style list/tree of that kind
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { SCREENS } from '../registry';
import { filterOptions, ListPopup, PickBox, PickValue, type ListOption } from '../../ui/ListPopup';
import { HotLabel } from '../../ui/MenuPanel';
import type { Kind, MasterKind } from '@/lib/tally/types';

export interface MasterKindInfo {
  kind: MasterKind;
  label: string;
  plural: string;
  section: 'Accounting Masters' | 'Inventory Masters' | 'Statutory Masters' | 'Payroll Masters';
  /** Feature flag that must be on (company.features). */
  feature?:
    'inventory' | 'costCentres' | 'multiCurrency' | 'budgets' | 'multipleGodowns' | 'payroll' | 'tds' | 'tcs';
  hotkey?: string;
}

export const MASTER_KINDS: MasterKindInfo[] = [
  { kind: 'group', label: 'Group', plural: 'Groups', section: 'Accounting Masters', hotkey: 'g' },
  { kind: 'ledger', label: 'Ledger', plural: 'Ledgers', section: 'Accounting Masters', hotkey: 'l' },
  { kind: 'currency', label: 'Currency', plural: 'Currencies', section: 'Accounting Masters', hotkey: 'r' },
  {
    kind: 'voucherType',
    label: 'Voucher Type',
    plural: 'Voucher Types',
    section: 'Accounting Masters',
    hotkey: 'v',
  },
  {
    kind: 'costCategory',
    label: 'Cost Category',
    plural: 'Cost Categories',
    section: 'Accounting Masters',
    feature: 'costCentres',
    hotkey: 'y',
  },
  {
    kind: 'costCentre',
    label: 'Cost Centre',
    plural: 'Cost Centres',
    section: 'Accounting Masters',
    feature: 'costCentres',
    hotkey: 'n',
  },
  {
    kind: 'budget',
    label: 'Budget',
    plural: 'Budgets',
    section: 'Accounting Masters',
    feature: 'budgets',
    hotkey: 'b',
  },
  {
    kind: 'scenario',
    label: 'Scenario',
    plural: 'Scenarios',
    section: 'Accounting Masters',
    feature: 'budgets',
    hotkey: 'e',
  },
  {
    kind: 'stockGroup',
    label: 'Stock Group',
    plural: 'Stock Groups',
    section: 'Inventory Masters',
    feature: 'inventory',
    hotkey: 'k',
  },
  {
    kind: 'stockCategory',
    label: 'Stock Category',
    plural: 'Stock Categories',
    section: 'Inventory Masters',
    feature: 'inventory',
    hotkey: 't',
  },
  {
    kind: 'stockItem',
    label: 'Stock Item',
    plural: 'Stock Items',
    section: 'Inventory Masters',
    feature: 'inventory',
    hotkey: 'i',
  },
  {
    kind: 'unit',
    label: 'Unit',
    plural: 'Units',
    section: 'Inventory Masters',
    feature: 'inventory',
    hotkey: 'u',
  },
  {
    kind: 'godown',
    label: 'Godown',
    plural: 'Godowns',
    section: 'Inventory Masters',
    feature: 'inventory',
    hotkey: 'o',
  },
  // Payroll area (screens/payroll), shown when F11 "Maintain Payroll" is on.
  {
    kind: 'employeeGroup',
    label: 'Employee Group',
    plural: 'Employee Groups',
    section: 'Payroll Masters',
    feature: 'payroll',
    hotkey: 'p',
  },
  {
    kind: 'employee',
    label: 'Employee',
    plural: 'Employees',
    section: 'Payroll Masters',
    feature: 'payroll',
    hotkey: 'm',
  },
  {
    kind: 'payHead',
    label: 'Pay Head',
    plural: 'Pay Heads',
    section: 'Payroll Masters',
    feature: 'payroll',
    hotkey: 'h',
  },
  {
    kind: 'attendanceType',
    label: 'Attendance/Production Type',
    plural: 'Attendance/Production Types',
    section: 'Payroll Masters',
    feature: 'payroll',
    hotkey: 'a',
  },
  // TDS / TCS area (screens/tds), shown when F11 Enable TDS / TCS is on.
  {
    kind: 'tdsNature',
    label: 'TDS Nature of Payment',
    plural: 'TDS Nature of Payments',
    section: 'Statutory Masters',
    feature: 'tds',
    hotkey: 'd',
  },
  {
    kind: 'tcsNature',
    label: 'TCS Nature of Goods',
    plural: 'TCS Nature of Goods',
    section: 'Statutory Masters',
    feature: 'tcs',
    hotkey: 's',
  },
];

export function kindInfo(kind: Kind): MasterKindInfo | undefined {
  return MASTER_KINDS.find((k) => k.kind === kind);
}

/** Display name of any master record. */
export function masterName(kind: Kind, data: unknown): string {
  const d = data as { name?: string; symbol?: string };
  return d.name ?? d.symbol ?? '';
}

const FEATURE_LABEL: Record<NonNullable<MasterKindInfo['feature']>, string> = {
  inventory: 'Maintain Inventory',
  costCentres: 'Enable Cost Centres',
  multiCurrency: 'Enable multiple Currencies',
  budgets: 'Enable Budgets and Scenarios',
  multipleGodowns: 'Enable multiple Godowns',
  payroll: 'Maintain Payroll',
  tds: 'Enable Tax Deducted at Source (TDS)',
  tcs: 'Enable Tax Collected at Source (TCS)',
};

interface MasterEntry {
  id: string;
  section: string;
  label: string;
  hotkey?: string;
  /** The master's feature is off (F11): listed greyed only with "Show Inactive". */
  inactive: boolean;
  run: () => void;
}

type MasterRow =
  | { kind: 'action'; id: string; label: string; run: () => void }
  | { kind: 'header'; id: string; label: string }
  | { kind: 'item'; id: string; entry: MasterEntry };

function useMasterEntries(mode: 'create' | 'alter' | 'chart'): MasterEntry[] {
  const app = useTally();
  const nav = useNav();
  const features = app.company?.data.features;
  return useMemo(() => {
    const out: MasterEntry[] = [];
    for (const info of MASTER_KINDS) {
      const inactive = Boolean(info.feature && !features?.[info.feature]);
      const label = mode === 'chart' ? info.plural : info.label;
      out.push({
        id: info.kind,
        section: info.section,
        label,
        hotkey: info.hotkey,
        inactive,
        run: () => {
          if (inactive) {
            app.notify(
              `${label}: turn on "${FEATURE_LABEL[info.feature!]}" in F11: Company Features first.`,
              'error',
            );
            return;
          }
          if (mode === 'create') nav.push(`${info.kind}.create`);
          else if (mode === 'alter') nav.push('master.pick', { kind: info.kind, target: 'alter' });
          else nav.push(`${info.kind}.list`);
        },
      });
    }
    // Price levels (adv-inventory): shown when F11 "Enable multiple Price Levels" is on.
    if (features?.inventory && features.priceLevels && mode !== 'chart') {
      out.push(
        {
          id: 'price-levels',
          section: 'Inventory Masters',
          label: 'Price Levels',
          inactive: false,
          run: () => nav.push('priceLevels.edit'),
        },
        {
          id: 'price-list',
          section: 'Inventory Masters',
          label: 'Price List (Stock Group)',
          inactive: false,
          run: () => nav.push('priceList.edit'),
        },
      );
    }
    if (features?.gst && mode !== 'chart') {
      out.push({
        id: 'gst-details',
        section: 'Statutory Details',
        label: 'GST Details',
        inactive: false,
        run: () => nav.push('company.alter', { section: 'gst' }),
      });
    }
    return out;
  }, [app, features, mode, nav]);
}

/**
 * "List of Masters" (§3.5): the selection-table pattern — a centred input box
 * over a list with right-aligned actions and the masters grouped under bold
 * headings. Typing filters (Backspace edits, Esc clears); the hot-key letter of
 * a master (shown in blue) opens it at once while nothing has been typed, so
 * Gateway → C → L still goes straight to Ledger Creation.
 */
function MastersListScreen({ mode }: { mode: 'create' | 'alter' | 'chart' }) {
  const nav = useNav();
  const entries = useMasterEntries(mode);
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const hasInactive = entries.some((e) => e.inactive);

  const rows = useMemo<MasterRow[]>(() => {
    const out: MasterRow[] = [
      { kind: 'action', id: 'a-company', label: 'Change Company', run: () => nav.push('company.select') },
    ];
    if (hasInactive) {
      out.push({
        kind: 'action',
        id: 'a-inactive',
        label: showInactive ? 'Hide Inactive' : 'Show Inactive',
        run: () => setShowInactive((s) => !s),
      });
    }
    const visible = entries.filter((e) => showInactive || !e.inactive);
    const sections: string[] = [];
    for (const e of visible) if (!sections.includes(e.section)) sections.push(e.section);
    for (const section of sections) {
      const inSection = visible.filter((e) => e.section === section);
      const matched = query
        ? new Set(
            filterOptions(
              inSection.map((e) => ({ id: e.id, label: e.label })),
              query,
            ).map((o) => o.id),
          )
        : null;
      const shown = matched ? inSection.filter((e) => matched.has(e.id)) : inSection;
      if (!shown.length) continue;
      out.push({ kind: 'header', id: `h-${section}`, label: section });
      for (const e of shown) out.push({ kind: 'item', id: e.id, entry: e });
    }
    return out;
  }, [entries, hasInactive, nav, query, showInactive]);

  const selectable = useMemo(
    () => rows.filter((r): r is Exclude<MasterRow, { kind: 'header' }> => r.kind !== 'header'),
    [rows],
  );
  const firstItem =
    selectable.find((r) => r.kind === 'item' && !r.entry.inactive) ??
    selectable.find((r) => r.kind === 'item');
  // Typed text that matches no master: nothing is current, so Enter does nothing (SPEC §6.2).
  const current =
    selectable.find((r) => r.id === cursor) ?? firstItem ?? (query ? null : selectable[0]) ?? null;

  const activate = (row: MasterRow | null) => {
    if (!row || row.kind === 'header') return;
    if (row.kind === 'action') row.run();
    else row.entry.run();
  };
  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = current ? selectable.indexOf(current) : -1;
    const n = Math.max(0, Math.min(selectable.length - 1, i + delta));
    setCursor(selectable[n]!.id);
  };

  useKeys(
    (k) => {
      if (k.inInput) return false;
      switch (k.combo) {
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageUp':
        case 'Home':
        case 'Ctrl+Home':
          if (selectable[0]) setCursor(selectable[0].id);
          return true;
        case 'PageDown':
        case 'End':
        case 'Ctrl+End':
          if (selectable.length) setCursor(selectable[selectable.length - 1]!.id);
          return true;
        case 'Enter':
          activate(current);
          return true;
        case 'Backspace':
          if (!query) return false;
          setQuery((q) => q.slice(0, -1));
          setCursor(null);
          return true;
        case 'Esc':
          // Esc first clears the typed text, then leaves the screen (Shell pops it).
          if (!query) return false;
          setQuery('');
          setCursor(null);
          return true;
        case 'Space':
          // Space is not a "char" in the key dispatcher; it only matters inside typed text.
          if (query) setQuery((q) => `${q} `);
          return true;
      }
      if (k.char) {
        if (!query) {
          const ch = k.char.toLowerCase();
          const hit = entries.find((e) => e.hotkey === ch && !e.inactive);
          if (hit) {
            hit.run();
            return true;
          }
        }
        setQuery((q) => q + k.char);
        setCursor(null);
        return true;
      }
      return false;
    },
    { priority: PRIORITY.screen + 1 },
  );

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);

  const listRef = useRef<HTMLDivElement>(null);
  const currentId = current?.id ?? null;
  useEffect(() => {
    const el = listRef.current;
    if (!el || !currentId) return;
    const row = el.querySelector<HTMLElement>(`[data-row="${CSS.escape(currentId)}"]`);
    if (!row) return;
    if (row.offsetTop < el.scrollTop) el.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = row.offsetTop + row.offsetHeight - el.clientHeight;
  }, [currentId]);

  const actions = rows.filter((r): r is Extract<MasterRow, { kind: 'action' }> => r.kind === 'action');
  const body = rows.filter((r) => r.kind !== 'action');
  const listTitle = mode === 'chart' ? 'Chart of Accounts' : 'List of Masters';

  return (
    <div className="t-select-center t-masters-list" data-testid={`t-masters-${mode}`}>
      {/* Same box as <PickBox>, with its own caption class: this screen stays in the
          stack under master.pick, whose "Name of …" caption tests look up by class. */}
      <div className="t-pickbox">
        <div className="t-pickbox-caption">{mode === 'chart' ? 'Chart of Accounts' : 'Masters'}</div>
        <PickValue value={query} testId="t-masters-query" />
      </div>
      <div className="t-list is-inline" role="listbox" aria-label={listTitle}>
        <div className="t-list-title">{listTitle}</div>
        <div className="t-list-actions">
          {actions.map((a) => (
            <div
              key={a.id}
              data-row={a.id}
              className={`t-list-action ${a === current ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(a.id)}
              onClick={() => activate(a)}
            >
              {a.label}
            </div>
          ))}
        </div>
        <div className="t-list-items has-groups" ref={listRef}>
          {body.map((r) =>
            r.kind === 'header' ? (
              <div key={r.id} className="t-list-header">
                {r.label}
              </div>
            ) : r.kind === 'item' ? (
              <div
                key={r.id}
                data-row={r.id}
                role="option"
                aria-selected={r === current}
                aria-disabled={r.entry.inactive || undefined}
                className={`t-list-item ${r === current ? 'is-active' : ''} ${r.entry.inactive ? 'is-disabled' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setCursor(r.id)}
                onClick={() => activate(r)}
              >
                <span className="t-list-label">
                  <HotLabel
                    label={r.entry.label}
                    hotkey={query || r.entry.inactive ? undefined : r.entry.hotkey}
                  />
                </span>
              </div>
            ) : null,
          )}
          {body.length === 0 ? <div className="t-list-empty">No matching masters</div> : null}
        </div>
      </div>
    </div>
  );
}

export function MastersCreate() {
  return <MastersListScreen mode="create" />;
}
export function MastersAlter() {
  return <MastersListScreen mode="alter" />;
}
export function MastersChart() {
  return <MastersListScreen mode="chart" />;
}

/**
 * Generic picker: shows "List of <Plural>" in the side panel; Enter opens
 * `<kind>.alter` (or `<kind>.display` when target = 'display').
 * Params: { kind, target: 'alter' | 'display' }.
 */
export function MasterPick({ params }: { params: { kind: MasterKind; target?: 'alter' | 'display' } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const info = kindInfo(params.kind);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const records = app.store.list(books.companyId, params.kind);
  void books;

  const options = useMemo<ListOption[]>(
    () =>
      records
        .map((r) => ({ id: r.id, label: masterName(params.kind, r.data) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [records, params.kind],
  );
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;

  const open = (id: string) => {
    const target = params.target === 'display' && SCREENS[`${params.kind}.display`] ? 'display' : 'alter';
    nav.replace(`${params.kind}.${target}`, { id });
  };

  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (idx > 0) setHighlight(filtered[idx - 1]!.id);
        return true;
      case 'Down':
        if (idx < filtered.length - 1) setHighlight(filtered[idx + 1]!.id);
        return true;
      case 'PageDown':
        setHighlight(filtered[Math.min(filtered.length - 1, idx + 15)]?.id ?? null);
        return true;
      case 'PageUp':
        setHighlight(filtered[Math.max(0, idx - 15)]?.id ?? null);
        return true;
      case 'Enter':
        if (current) open(current.id);
        return true;
      case 'Alt+C':
        nav.replace(`${params.kind}.create`);
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Space':
        // Space is not a "char" in the key dispatcher — type it into the name ("temp led").
        if (k.inInput) return false;
        setQuery((q) => q + ' ');
        setHighlight(null);
        return true;
      case 'Esc':
        // Esc first clears the typed name, then leaves the screen (Shell pops it).
        if (!query) return false;
        setQuery('');
        setHighlight(null);
        return true;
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
  ]);

  return (
    <div className="t-pick t-select-center" data-testid="t-master-pick">
      <PickBox heading={`Name of ${info?.label ?? params.kind}`}>
        <PickValue value={query} testId="t-pick-query" />
      </PickBox>
      <ListPopup
        inline
        title={`List of ${params.kind === 'ledger' ? 'Ledger Accounts' : (info?.plural ?? params.kind)}`}
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={open}
        onHover={setHighlight}
        onCreate={() => nav.replace(`${params.kind}.create`)}
      />
    </div>
  );
}
