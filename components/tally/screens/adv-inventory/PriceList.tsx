'use client';

/**
 * Price Levels and Price Lists (F11 "Enable multiple Price Levels"):
 *
 *   priceLevels.edit                         Price Levels: names of the levels (renames follow through)
 *   priceList.edit {stockGroupId?, level?, from?}   Price List (Stock Group): Applicable From, then per item
 *                                            From / Less Than quantity slabs with Rate and Disc %
 *   priceLevel.parties                       Party Price Levels: default level of each party (Enter sets,
 *                                            Space marks several)
 *
 * In Sales item invoices the item Rate comes from the party's level, the price list
 * applicable on the voucher date and the quantity slab (lib/tally/engine/stock-adv.ts).
 */
import { useMemo, useState } from 'react';
import { itemsUnderGroup } from '@/lib/tally/engine/inventory-reports';
import { priceListEntry } from '@/lib/tally/engine/stock-adv';
import { formatDate, formatQty } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate, PriceSlab, TallyRecord } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { AmountInput, DateInput, NumberInput, SelectInput, TextInput, TForm, withNone } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import {
  CompanyCaption,
  pickOne,
  tableExport,
  useReportKeys,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from '../reports-inventory/common';
import './adv-inventory.css';
import { advReportButtons } from './chrome';
import { draftToSlabs, withPriceList } from './logic';

function FeatureNote() {
  const app = useTally();
  if (app.company?.data.features.priceLevels) return null;
  return (
    <div className="t-adv-note">
      Price levels are not enabled. Turn on &quot;Enable multiple Price Levels&quot; in F11: Company Features
      to use them in invoices.
    </div>
  );
}

/* ============================================================ price levels */

interface LevelRow {
  key: string;
  original: string | null;
  name: string;
}

export function PriceLevelsScreen() {
  const app = useTally();
  if (!app.company) return null;
  return <PriceLevelsForm key={app.company.id} />;
}

function withTrailingRow(rows: LevelRow[]): LevelRow[] {
  const out = rows.filter((r, i) => r.name.trim() || r.original !== null || i === rows.length - 1);
  if (!out.length || out[out.length - 1]!.name.trim()) out.push({ key: newId(), original: null, name: '' });
  return out;
}

function PriceLevelsForm() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [rows, setRows] = useState<LevelRow[]>(() =>
    withTrailingRow(
      (app.company?.data.priceLevels ?? []).map((name) => ({ key: newId(), original: name, name })),
    ),
  );
  const [dirty, setDirty] = useState(false);

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  const accept = () => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const n = r.name.trim();
      if (!n) continue;
      if (seen.has(n.toLowerCase())) {
        app.notify(`Price level "${n}" is entered twice.`, 'error');
        return false;
      }
      seen.add(n.toLowerCase());
      names.push(n);
    }
    // Renamed levels: carry the new name into price lists and party levels.
    const renames = new Map<string, string>();
    for (const r of rows)
      if (r.original && r.name.trim() && r.name.trim() !== r.original)
        renames.set(r.original.toLowerCase(), r.name.trim());
    const changed: TallyRecord[] = [];
    if (renames.size) {
      for (const item of books.stockItems.values()) {
        const list = item.data.priceList;
        if (!list?.some((p) => renames.has(p.level.toLowerCase()))) continue;
        changed.push({
          ...item,
          data: {
            ...item.data,
            priceList: list.map((p) => ({ ...p, level: renames.get(p.level.toLowerCase()) ?? p.level })),
          },
        });
      }
      for (const l of books.ledgers.values()) {
        const lv = l.data.priceLevel;
        if (lv && renames.has(lv.toLowerCase()))
          changed.push({ ...l, data: { ...l.data, priceLevel: renames.get(lv.toLowerCase()) } });
      }
    }
    const latest = app.store.get<'company'>(books.companyId) ?? books.company;
    app.store.putMany([{ ...latest, data: { ...latest.data, priceLevels: names } }, ...changed]);
    app.notify(`${names.length} price level(s) saved.`, 'success');
    nav.pop();
  };

  return (
    <div className="t-adv-form" data-testid="t-price-levels">
      <TForm onAccept={accept} dirty={dirty}>
        <FeatureNote />
        <div className="t-adv-top">
          <b>Price Levels</b> <span className="t-adv-hint">(for example Wholesale, Retail, Dealer)</span>
        </div>
        <div className="t-adv-grid t-adv-levels">
          <div className="t-adv-row is-caption">
            <span>S.No.</span>
            <span>Name of Price Level</span>
          </div>
          {rows.map((r, i) => (
            <div className="t-adv-row" key={r.key}>
              <span>{i + 1}.</span>
              <TextInput
                bare
                label="Name of Price Level"
                value={r.name}
                onChange={(v) => {
                  setRows((s) => withTrailingRow(s.map((x) => (x.key === r.key ? { ...x, name: v } : x))));
                  setDirty(true);
                }}
                testId={`t-price-level-${i}`}
              />
            </div>
          ))}
        </div>
      </TForm>
    </div>
  );
}

/* ============================================================== price list */

export interface PriceListParams {
  stockGroupId?: string | null;
  level?: string;
  from?: ISODate;
}

interface SlabDraft {
  key: string;
  lessThan: number | null;
  rate: number | null;
  disc: number | null;
}

function slabsToDraft(slabs: PriceSlab[] | undefined): SlabDraft[] {
  return (slabs ?? []).map((s) => ({
    key: newId(),
    lessThan: s.lessThanQty ?? null,
    rate: s.rate,
    disc: s.discount ?? null,
  }));
}

/** Rows shown for an item: its slabs plus one empty slab while the last one has a "Less Than". */
function shownSlabs(list: SlabDraft[]): SlabDraft[] {
  const last = list[list.length - 1];
  if (!last || last.lessThan !== null)
    return [...list, { key: `new-${list.length}`, lessThan: null, rate: null, disc: null }];
  return list;
}

export function PriceListScreen({ params }: ScreenProps<PriceListParams>) {
  const app = useTally();
  if (!app.company) return null;
  return <PriceListForm key={app.company.id} params={params} />;
}

function PriceListForm({ params }: { params: PriceListParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const levels = useMemo(() => books.data.priceLevels ?? [], [books]);
  const [groupId, setGroupId] = useState<string | null>(params.stockGroupId ?? null);
  const [level, setLevel] = useState<string | null>(params.level ?? levels[0] ?? null);
  const [from, setFrom] = useState<ISODate>(params.from ?? app.date);
  const [edits, setEdits] = useState<Map<string, SlabDraft[]>>(() => new Map());
  const dirty = edits.size > 0;

  const groupOptions = useMemo<ListOption[]>(
    () =>
      withNone(
        [...books.stockGroups.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
        '♦ All Items',
      ),
    [books],
  );
  const levelOptions = useMemo<ListOption[]>(() => levels.map((l) => ({ id: l, label: l })), [levels]);
  const itemIds = useMemo(
    () =>
      groupId
        ? itemsUnderGroup(books, groupId)
        : [...books.stockItems.values()]
            .sort((a, b) => a.data.name.localeCompare(b.data.name))
            .map((i) => i.id),
    [books, groupId],
  );

  const stored = (itemId: string): SlabDraft[] => {
    if (!level) return [];
    return slabsToDraft(priceListEntry(books.stockItems.get(itemId)?.data, level, from)?.slabs);
  };
  const slabsOf = (itemId: string) => edits.get(itemId) ?? stored(itemId);

  const resetEdits = () => setEdits(new Map());
  const setSlab = (itemId: string, index: number, patch: Partial<SlabDraft>) => {
    setEdits((m) => {
      const cur = shownSlabs(m.get(itemId) ?? stored(itemId));
      const next = cur.map((s, i) => (i === index ? { ...s, ...patch } : s));
      // Drop trailing blank slabs (they come back as the empty row).
      while (
        next.length &&
        next[next.length - 1]!.rate === null &&
        next[next.length - 1]!.lessThan === null &&
        next[next.length - 1]!.disc === null
      )
        next.pop();
      const copy = new Map(m);
      copy.set(itemId, next);
      return copy;
    });
  };

  const accept = () => {
    if (!level) {
      app.notify('Select the Price Level first.', 'error');
      return false;
    }
    const changed: TallyRecord<'stockItem'>[] = [];
    for (const [itemId, list] of edits) {
      const rec = books.stockItems.get(itemId);
      if (!rec) continue;
      const slabs = draftToSlabs(list);
      const current = priceListEntry(rec.data, level, from);
      const same = current && JSON.stringify(current.slabs) === JSON.stringify(slabs);
      if (same) continue;
      if (!slabs.length && !(current && current.from === from)) continue;
      changed.push({
        ...rec,
        data: { ...rec.data, priceList: withPriceList(rec.data, level, from, slabs.length ? slabs : null) },
      });
    }
    if (changed.length) app.store.putMany(changed);
    app.notify(
      changed.length ? `Price list saved for ${changed.length} item(s).` : 'No changes to the price list.',
      'success',
    );
    nav.pop();
  };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  return (
    <div className="t-adv-form" data-testid="t-price-list">
      <TForm onAccept={accept} dirty={dirty}>
        <FeatureNote />
        <div className="t-adv-top">
          <SelectInput
            label="Stock Group"
            title="List of Stock Groups"
            options={groupOptions}
            value={groupId}
            emptyLabel="♦ All Items"
            onChange={(id) => {
              if (id === groupId) return;
              setGroupId(id);
              resetEdits();
            }}
            labelWidth={160}
            testId="t-pl-group"
          />
          <SelectInput
            label="Price Level"
            title="List of Price Levels"
            options={levelOptions}
            value={level}
            required="Price Level cannot be empty"
            onChange={(id) => {
              if (id === level) return;
              setLevel(id);
              resetEdits();
            }}
            onCreate={() => {
              nav.push('priceLevels.edit');
              return null;
            }}
            createLabel="Create Price Level"
            labelWidth={160}
            testId="t-pl-level"
          />
          <DateInput
            label="Applicable From"
            value={from}
            onChange={(d) => {
              if (d === from) return;
              setFrom(d);
              resetEdits();
            }}
            labelWidth={160}
            testId="t-pl-from"
          />
          {levels.length === 0 ? (
            <div className="t-adv-hint">No price levels yet — create them first (Alt+C on Price Level).</div>
          ) : null}
        </div>
        <div className="t-adv-grid t-adv-pl" data-testid="t-pl-grid">
          <div className="t-adv-row is-caption">
            <span>Particulars</span>
            <span className="is-num">From</span>
            <span className="is-num">Less Than</span>
            <span className="is-num">Rate</span>
            <span className="is-num">Disc %</span>
          </div>
          {level
            ? itemIds.map((itemId) => {
                const item = books.stockItems.get(itemId)!.data;
                const decimals = books.unitDecimals(item.unitId);
                const list = shownSlabs(slabsOf(itemId));
                let prevLess = 0;
                return list.map((s, i) => {
                  const fromQty = i === 0 ? 0 : prevLess;
                  prevLess = s.lessThan ?? prevLess;
                  return (
                    <div
                      className="t-adv-row"
                      key={`${itemId}-${s.key}`}
                      data-pl-item={itemId}
                      data-pl-index={i}
                    >
                      <span className={`t-adv-name ${i ? 'is-sub' : ''}`} title={item.name}>
                        {i === 0 ? item.name : ''}
                      </span>
                      <span className="is-num">{fromQty ? formatQty(fromQty, '', decimals) : ''}</span>
                      <NumberInput
                        bare
                        label="Less Than"
                        value={s.lessThan}
                        decimals={decimals}
                        min={0}
                        onChange={(v) => setSlab(itemId, i, { lessThan: v })}
                        testId={`t-pl-less-${itemId}-${i}`}
                      />
                      <AmountInput
                        bare
                        label="Rate"
                        value={s.rate}
                        onChange={(v) => setSlab(itemId, i, { rate: v })}
                        testId={`t-pl-rate-${itemId}-${i}`}
                      />
                      <NumberInput
                        bare
                        label="Disc %"
                        value={s.disc}
                        decimals={2}
                        min={0}
                        max={100}
                        onChange={(v) => setSlab(itemId, i, { disc: v })}
                        testId={`t-pl-disc-${itemId}-${i}`}
                      />
                    </div>
                  );
                });
              })
            : null}
          {level && itemIds.length === 0 ? (
            <div className="t-adv-hint">No stock items in this group.</div>
          ) : null}
        </div>
        <div className="t-adv-total">
          {level
            ? `Price Level: ${level} · Applicable from ${formatDate(from)} · ${itemIds.length} item(s)`
            : 'Select a price level'}
        </div>
      </TForm>
    </div>
  );
}

/* ====================================================== party price levels */

const PARTY_COLS: VColumn[] = [
  { key: 'name', label: 'Name of Party', exportLabel: 'Party' },
  { key: 'group', label: 'Under', width: 200 },
  { key: 'level', label: 'Price Level', width: 200, rule: true, align: 'left' },
];

export function PartyPriceLevelsScreen() {
  const app = useTally();
  const books = useBooks();
  const table = useTableState();
  const levels = useMemo(() => books.data.priceLevels ?? [], [books]);

  const rows = useMemo<VRow[]>(() => {
    const ids = new Set<string>();
    for (const name of ['Sundry Debtors', 'Branch / Divisions']) {
      const g = books.groupByName(name);
      if (g) for (const id of books.ledgersUnder(g.id)) ids.add(id);
    }
    for (const l of books.ledgers.values()) if (l.data.priceLevel) ids.add(l.id);
    return [...ids]
      .map((id) => books.ledgers.get(id)!)
      .filter(Boolean)
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((l) => ({
        key: l.id,
        cells: {
          name: l.data.name,
          group: books.groups.get(l.data.groupId ?? '')?.data.name ?? '',
          level: l.data.priceLevel ?? '',
        },
        selectable: true,
      }));
  }, [books]);

  const assign = (keys: string[]) => {
    if (!keys.length) return;
    if (!levels.length) {
      app.notify('Create the price levels first (Price Levels).', 'error');
      return;
    }
    const first = books.ledgers.get(keys[0]!)?.data.priceLevel;
    const options: ListOption[] = [
      { id: '__none__', label: '♦ Not Applicable', special: true },
      ...levels.map((l) => ({ id: l, label: l })),
    ];
    void pickOne(app, 'List of Price Levels', options, first ?? '__none__').then((id) => {
      if (!id) return;
      const level = id === '__none__' ? undefined : id;
      const changed = keys
        .map((k) => books.ledgers.get(k))
        .filter((l): l is TallyRecord<'ledger'> => Boolean(l) && l!.data.priceLevel !== level)
        .map((l) => ({ ...l, data: { ...l.data, priceLevel: level } }));
      if (changed.length) app.store.putMany(changed);
      table.setMarked(new Set());
      app.notify(
        `Price level ${level ? `"${level}"` : 'removed'} for ${keys.length} part${keys.length === 1 ? 'y' : 'ies'}.`,
        'success',
      );
    });
  };

  useReportKeys({});
  useButtons(advReportButtons({ f2: 'Date', hiddenCount: table.hidden.flat().length, enter: 'Set Level' }));
  useReportExport(() => tableExport('Party Price Levels', '', PARTY_COLS, rows));

  return (
    <div className="t-adv-screen" data-testid="t-party-levels">
      <FeatureNote />
      <div className="t-adv-fill">
        <VTable
          columns={PARTY_COLS}
          rows={rows}
          state={table}
          leftCols={2}
          captionRight={<CompanyCaption period="Default price level in Sales invoices" />}
          onKey={(combo, row) => {
            if (combo !== 'Enter') return false;
            assign(table.marked.size ? [...table.marked] : row ? [row.key] : []);
            return true;
          }}
          emptyText="No parties under Sundry Debtors."
          testId="t-party-levels-table"
        />
      </div>
    </div>
  );
}
