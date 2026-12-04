'use client';

/**
 * Screens of the inventory masters area:
 *   <kind>.create            Creation form (clears for the next master after Accept)
 *   <kind>.alter   {id}      Alteration form (Alt+D deletes, PageUp/PageDown steps)
 *   <kind>.display {id}      Read-only view (Ctrl+Enter alters)
 *   <kind>.list              Chart of Accounts style tree/list (Enter alters, Alt+C creates,
 *                            Alt+D deletes, typing filters)
 * kind ∈ stockGroup, stockCategory, stockItem, unit, godown.
 */
import { useEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ButtonDef, ScreenProps } from '../../core/screens';
import { deleteInventoryMaster, InventoryMasterForm, type FormMode } from './forms';
import { useEditLogButton } from '../edit-log/EditLogButton';
import {
  filterTree,
  godownRows,
  INV_KIND_INFO,
  invName,
  stockCategoryRows,
  stockGroupRows,
  stockItemRows,
  unitRows,
  type InvKind,
  type TreeRow,
} from './logic';
import styles from './inventory-masters.module.css';

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/* ------------------------------------------------------------- form screens */

function MasterFormScreen({ kind, mode, id }: { kind: InvKind; mode: FormMode; id?: string }) {
  const app = useTally();
  const nav = useNav();
  // Bumped after each creation so the form clears for the next master (TallyPrime behaviour).
  const [round, setRound] = useState(0);
  const record = id ? app.store.get<InvKind>(id) : undefined;

  const buttons: ButtonDef[] = [
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
  ];
  if (mode === 'alter') buttons.push({ key: 'Alt+D', label: 'Delete' });
  // Alt+Q: Edit Log of the master being altered (edit-log area).
  buttons.push(...useEditLogButton(mode === 'alter' ? id : null));
  if (mode !== 'create') {
    buttons.push({ key: 'PageUp', label: 'Previous' }, { key: 'PageDown', label: 'Next' });
  }
  if (mode === 'display') buttons.push({ key: 'Ctrl+Enter', label: 'Alter' });
  else buttons.push({ key: 'Ctrl+A', label: 'Accept' });
  if (kind === 'stockItem' && mode !== 'display')
    buttons.push({ key: '-', label: '' }, { key: 'F12', label: 'Configure' });
  useButtons(buttons);

  if (mode !== 'create' && !record) {
    return (
      <div className="t-missing" data-testid="t-missing">
        <p>This {INV_KIND_INFO[kind].label.toLowerCase()} no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }

  return (
    <div className={styles.screen} data-testid={`t-inv-${kind}-${mode}`}>
      <InventoryMasterForm
        key={`${id ?? 'new'}:${round}`}
        kind={kind}
        id={id}
        mode={mode}
        onSaved={(savedId) => {
          const rec = app.store.get<InvKind>(savedId);
          const name = rec ? invName(kind, rec.data) : '';
          if (mode === 'create') {
            app.notify(`${INV_KIND_INFO[kind].label} "${name}" created.`, 'success');
            setRound((r) => r + 1);
          } else {
            app.notify(`${INV_KIND_INFO[kind].label} "${name}" altered.`, 'success');
            nav.pop();
          }
        }}
        onQuit={() => nav.pop()}
      />
    </div>
  );
}

function createScreen(kind: InvKind) {
  return function CreateScreen() {
    return <MasterFormScreen kind={kind} mode="create" />;
  };
}
function alterScreen(kind: InvKind) {
  return function AlterScreen({ params }: ScreenProps<{ id?: string }>) {
    return <MasterFormScreen kind={kind} mode="alter" id={params.id} />;
  };
}
function displayScreen(kind: InvKind) {
  return function DisplayScreen({ params }: ScreenProps<{ id?: string }>) {
    return <MasterFormScreen kind={kind} mode="display" id={params.id} />;
  };
}

/* -------------------------------------------------------------- list screen */

interface ListColumn {
  key: string;
  label: string;
  width: number;
  align?: 'right';
  hideOnMobile?: boolean;
}

const LIST_COLUMNS: Record<InvKind, ListColumn[]> = {
  stockItem: [
    { key: 'units', label: 'Units', width: 90, hideOnMobile: true },
    { key: 'qty', label: 'Opening Qty', width: 140, align: 'right' },
    { key: 'value', label: 'Opening Value', width: 140, align: 'right', hideOnMobile: true },
  ],
  stockGroup: [
    { key: 'under', label: 'Under', width: 240, hideOnMobile: true },
    { key: 'items', label: 'Items', width: 80, align: 'right' },
  ],
  stockCategory: [{ key: 'under', label: 'Under', width: 240 }],
  unit: [
    { key: 'formal', label: 'Formal Name', width: 200 },
    { key: 'type', label: 'Type', width: 100, hideOnMobile: true },
    { key: 'uqc', label: 'UQC', width: 180, hideOnMobile: true },
  ],
  godown: [
    { key: 'under', label: 'Under', width: 200, hideOnMobile: true },
    { key: 'address', label: 'Address', width: 280, hideOnMobile: true },
  ],
};

const ROW_H = 20;
const OVERSCAN = 12;

function rowsFor(kind: InvKind, books: ReturnType<typeof useBooks>): TreeRow[] {
  switch (kind) {
    case 'stockItem':
      return stockItemRows(books);
    case 'stockGroup':
      return stockGroupRows(books);
    case 'stockCategory':
      return stockCategoryRows(books);
    case 'unit':
      return unitRows(books);
    case 'godown':
      return godownRows(books);
  }
}

function MasterListScreen({ kind }: { kind: InvKind }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const info = INV_KIND_INFO[kind];
  const columns = LIST_COLUMNS[kind];

  const rows = useMemo(() => rowsFor(kind, books), [kind, books]);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => filterTree(rows, query), [rows, query]);
  const [cursorKey, setCursorKey] = useState<string | null>(null);

  // Cursor: the chosen row if still visible, else the first row that really matches the query.
  const cursor = useMemo(() => {
    if (!filtered.length) return -1;
    if (cursorKey) {
      const i = filtered.findIndex((r) => r.key === cursorKey);
      if (i >= 0) return i;
    }
    const q = query.trim().toLowerCase();
    if (q) {
      const i = filtered.findIndex((r) => r.search.includes(q) && r.kind === kind);
      if (i >= 0) return i;
      const j = filtered.findIndex((r) => r.search.includes(q));
      if (j >= 0) return j;
    }
    return 0;
  }, [filtered, cursorKey, query, kind]);
  const current = cursor >= 0 ? filtered[cursor]! : null;

  /* virtual window */
  const bodyRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h) setViewH(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(filtered.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);
  const pageRows = Math.max(1, Math.floor(viewH / ROW_H) - 1);

  const ensureVisible = (index: number) => {
    const el = bodyRef.current;
    if (!el) return;
    const top = index * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  };

  const moveTo = (index: number) => {
    if (!filtered.length) return;
    const i = Math.max(0, Math.min(filtered.length - 1, index));
    setCursorKey(filtered[i]!.key);
    ensureVisible(i);
  };

  // Keep the cursor row in view when the filter / data changes.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || cursor < 0) return;
    const top = cursor * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  }, [cursor]);

  const open = (row: TreeRow | null) => {
    if (row) nav.push(`${row.kind}.alter`, { id: row.id });
  };
  const create = () => nav.push(`${kind}.create`);
  const remove = async (row: TreeRow | null) => {
    if (!row) return;
    const idx = cursor;
    if (await deleteInventoryMaster(app, row.kind, row.id)) {
      const next = filtered[idx + 1] ?? filtered[idx - 1];
      setCursorKey(next?.key ?? null);
    }
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'Up':
        moveTo(cursor - 1);
        return true;
      case 'Down':
        moveTo(cursor + 1);
        return true;
      case 'PageUp':
        moveTo(cursor - pageRows);
        return true;
      case 'PageDown':
        moveTo(cursor + pageRows);
        return true;
      case 'Home':
      case 'Ctrl+Home':
        moveTo(0);
        return true;
      case 'End':
      case 'Ctrl+End':
        moveTo(filtered.length - 1);
        return true;
      case 'Enter':
      case 'Ctrl+Enter':
        open(current);
        return true;
      case 'Alt+C':
        create();
        return true;
      case 'Alt+D':
        void remove(current);
        return true;
      case 'Backspace':
        if (!query) return false;
        setQuery((q) => q.slice(0, -1));
        setCursorKey(null);
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        setCursorKey(current?.key ?? null);
        return true;
      case 'Space':
        if (!query) return false;
        setQuery((q) => `${q} `);
        return true;
    }
    if (k.char) {
      setQuery((q) => q + k.char);
      setCursorKey(null);
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+C', label: `Create ${info.label}` },
    { key: 'Enter', label: 'Alter', disabled: !current },
    { key: 'Alt+D', label: 'Delete', disabled: !current },
  ]);

  const template = ['minmax(0,1fr)', ...columns.map((c) => `${c.width}px`)].join(' ');
  const mobileTemplate = [
    'minmax(0,1fr)',
    ...columns.filter((c) => !c.hideOnMobile).map((c) => `${c.width}px`),
  ].join(' ');
  const counted = useMemo(() => filtered.filter((r) => r.kind === kind).length, [filtered, kind]);
  const total = useMemo(() => rows.filter((r) => r.kind === kind).length, [rows, kind]);

  return (
    <div
      className={styles.list}
      data-testid={`t-inv-${kind}-list`}
      style={{ ['--inv-cols' as string]: template, ['--inv-cols-m' as string]: mobileTemplate }}
    >
      <div className={styles.listHead}>
        <span className={styles.listTitle}>List of {info.plural}</span>
        <span className={styles.listCompany}>{app.company?.data.name ?? ''}</span>
      </div>
      <div className={styles.listFilter}>
        {query ? (
          <>
            <span>Find :</span>
            <span className={styles.listQuery} data-testid="t-inv-list-query">
              {query}
            </span>
            <span className="t-caret" />
          </>
        ) : (
          <span>Type to find · Enter: Alter · Alt+C: Create · Alt+D: Delete</span>
        )}
      </div>
      <div className={cx(styles.listColHead, styles.gridCols)} role="row">
        <div>{kind === 'unit' ? 'Symbol' : 'Particulars'}</div>
        {columns.map((c) => (
          <div
            key={c.key}
            className={cx(c.align === 'right' && styles.right, c.hideOnMobile && styles.listHideMobile)}
          >
            {c.label}
          </div>
        ))}
      </div>
      <div
        className={styles.listBody}
        ref={bodyRef}
        role="grid"
        aria-label={`List of ${info.plural}`}
        onScroll={(e: UIEvent<HTMLDivElement>) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {filtered.length === 0 ? (
          <div className={styles.listEmpty}>
            {query
              ? 'No matching entries'
              : `No ${info.plural.toLowerCase()} yet. Press Alt+C to create one.`}
          </div>
        ) : (
          <div style={{ height: filtered.length * ROW_H, position: 'relative' }}>
            <div style={{ position: 'absolute', top: first * ROW_H, left: 0, right: 0 }}>
              {filtered.slice(first, last).map((r, i) => {
                const index = first + i;
                return (
                  <div
                    key={r.key}
                    role="row"
                    aria-selected={index === cursor || undefined}
                    data-row={r.key}
                    data-testid="t-inv-list-row"
                    className={cx(
                      styles.listRow,
                      styles.gridCols,
                      r.bold && styles.bold,
                      kind === 'stockItem' && r.kind === 'stockItem' && styles.item,
                      index === cursor && styles.active,
                    )}
                    onClick={() => setCursorKey(r.key)}
                    onDoubleClick={() => open(r)}
                  >
                    <div style={{ paddingLeft: 6 + r.level * 18 }} title={r.label}>
                      {r.label}
                    </div>
                    {columns.map((c) => (
                      <div
                        key={c.key}
                        className={cx(
                          c.align === 'right' && styles.right,
                          c.hideOnMobile && styles.listHideMobile,
                        )}
                      >
                        {r.cells?.[c.key] ?? ''}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <div className={styles.listFoot}>
        <span>
          {query ? `${counted} of ${total}` : total}{' '}
          {total === 1 ? info.label.toLowerCase() : info.plural.toLowerCase()}
        </span>
        <span>{filtered.length > 0 ? `${cursor + 1} / ${filtered.length}` : ''}</span>
      </div>
    </div>
  );
}

function listScreen(kind: InvKind) {
  return function ListScreen() {
    return <MasterListScreen kind={kind} />;
  };
}

export const SCREEN_COMPONENTS = {
  create: createScreen,
  alter: alterScreen,
  display: displayScreen,
  list: listScreen,
};
