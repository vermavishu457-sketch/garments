'use client';

/**
 * Stock Query (Alt+S from vouchers, Go To → Stock Query, Statements of Inventory):
 *
 *   report.stock-query {itemId? | stockItemId?, date?}
 *
 * No item → "Name of Stock Item" picker (type to filter). Then, as on the current date:
 *   left   item details (group, category, unit, HSN/GST, standard cost / selling price / MRP),
 *          closing stock, godown-wise stock, batch-wise stock (batch items)
 *   right  last 5 purchases, last 5 sales, price-list rates per level (price levels on),
 *          pending sales / purchase order quantities (order processing on)
 *
 * Keys: Up/Down move over the purchase/sales lines, Enter opens the voucher, F4 changes
 * the item, F2 the date, Ctrl+E exports, Esc goes back.
 */
import { useMemo, useState } from 'react';
import { stockQuery, type StockQueryResult } from '@/lib/tally/engine/stock-adv';
import { formatAmount, formatDate, formatQty } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport, type ExportTable } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { changeDate } from '../../ui/Dialogs';
import { StockItemPicker } from '../reports-books/Pickers';
import { pickOne } from '../reports-inventory/common';
import './adv-inventory.css';

export interface StockQueryParams {
  itemId?: string;
  stockItemId?: string;
  date?: string;
}

export function StockQueryScreen({ params }: ScreenProps<StockQueryParams>) {
  const itemId = params.itemId ?? params.stockItemId;
  if (!itemId)
    return (
      <StockItemPicker
        params={{ next: 'report.stock-query', nextParams: params.date ? { date: params.date } : undefined }}
      />
    );
  return <StockQueryView key={itemId} itemId={itemId} initialDate={params.date} />;
}

interface Focusable {
  key: string;
  voucherId: string;
}

function StockQueryView({ itemId, initialDate }: { itemId: string; initialDate?: string }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [date, setDate] = useState(initialDate ?? app.date);
  const [cursor, setCursor] = useState<string | null>(null);
  const q = useMemo(() => stockQuery(books, itemId, date), [books, itemId, date]);
  const item = books.stockItems.get(itemId)?.data;

  const focusable = useMemo<Focusable[]>(
    () =>
      q
        ? [
            ...q.purchases.map((p) => ({ key: `p-${p.voucherId}`, voucherId: p.voucherId })),
            ...q.sales.map((s) => ({ key: `s-${s.voucherId}`, voucherId: s.voucherId })),
          ]
        : [],
    [q],
  );
  const idx = Math.max(
    0,
    focusable.findIndex((f) => f.key === cursor),
  );
  const current = focusable[idx] ?? null;

  const changeItem = () => {
    const options = [...books.stockItems.values()]
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((i) => ({ id: i.id, label: i.data.name }));
    void pickOne(app, 'List of Stock Items', options, itemId).then((id) => {
      if (id && id !== itemId) nav.replace('report.stock-query', { itemId: id, date });
    });
  };
  const changeQueryDate = () => {
    void changeDate(app, date, 'Stock as on').then((d) => d && setDate(d));
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'Up':
        if (focusable.length) setCursor(focusable[Math.max(0, idx - 1)]!.key);
        return true;
      case 'Down':
        if (focusable.length) setCursor(focusable[Math.min(focusable.length - 1, idx + 1)]!.key);
        return true;
      case 'Enter':
      case 'Ctrl+Enter':
        if (current) nav.push('voucher.entry', { voucherId: current.voucherId });
        return Boolean(current);
      case 'F2':
      case 'Alt+F2':
        changeQueryDate();
        return true;
      case 'F4':
      case 'Alt+S':
        changeItem();
        return true;
      case 'Ctrl+Q':
        nav.pop();
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Stock Item' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Display Vch', bar: 'bottom', disabled: !current },
  ]);

  useReportExport(() => exportTable(q, date));

  if (!q || !item) {
    return (
      <div className="t-adv-screen" data-testid="t-stock-query">
        <div className="t-adv-note">Stock item not found.</div>
      </div>
    );
  }

  const unit = q.unit;
  const fq = (n: number) => (n ? formatQty(n, unit, q.decimals) : '');
  const fa = (n: number) => formatAmount(n, { blankZero: true });
  const gstRate = item.gstApplicable
    ? (item.gstRate ?? books.stockGroups.get(item.groupId ?? '')?.data.gstRate)
    : undefined;

  const tradeTable = (title: string, list: StockQueryResult['purchases'], prefix: string, testId: string) => (
    <div className="t-sq-section" data-testid={testId}>
      <div className="t-sq-caption">{title}</div>
      {list.length === 0 ? (
        <div className="t-sq-empty">None</div>
      ) : (
        <table className="t-sq-table">
          <colgroup>
            <col style={{ width: '22%' }} />
            <col />
            <col style={{ width: '24%' }} />
            <col style={{ width: '20%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Date</th>
              <th>Party</th>
              <th className="is-num">Quantity</th>
              <th className="is-num">Rate</th>
            </tr>
          </thead>
          <tbody>
            {list.map((t) => {
              const key = `${prefix}-${t.voucherId}`;
              return (
                <tr
                  key={key}
                  className={`is-link ${current?.key === key ? 'is-active' : ''}`}
                  data-row={key}
                  title={`${t.voucherType} No. ${t.number}`}
                  onClick={() => setCursor(key)}
                  onDoubleClick={() => nav.push('voucher.entry', { voucherId: t.voucherId })}
                >
                  <td>{formatDate(t.date)}</td>
                  <td>{t.party}</td>
                  <td className="is-num">{fq(t.qty)}</td>
                  <td className="is-num">{fa(t.rate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );

  return (
    <div className="t-adv-screen" data-testid="t-stock-query">
      <div className="t-adv-head">
        <div>
          <span>Stock Item : </span>
          <span className="t-adv-head-title" data-testid="t-sq-item">
            {q.name}
          </span>
        </div>
        <div className="t-adv-head-right">
          <div style={{ fontWeight: 700 }}>{app.company?.data.name ?? ''}</div>
          <div>as on {formatDate(date)}</div>
        </div>
      </div>
      <div className="t-sq">
        <div className="t-sq-col">
          <div className="t-sq-section">
            <div className="t-sq-caption">Item Details</div>
            <div className="t-sq-kv" data-testid="t-sq-details">
              <span>Under</span>
              <span>:</span>
              <span>{q.groupName}</span>
              {q.categoryName ? (
                <>
                  <span>Category</span>
                  <span>:</span>
                  <span>{q.categoryName}</span>
                </>
              ) : null}
              <span>Units</span>
              <span>:</span>
              <span>{unit || 'Not Applicable'}</span>
              {item.partNo ? (
                <>
                  <span>Part No.</span>
                  <span>:</span>
                  <span>{item.partNo}</span>
                </>
              ) : null}
              {books.data.features.gst ? (
                <>
                  <span>HSN/SAC</span>
                  <span>:</span>
                  <span>{item.hsn || books.stockGroups.get(item.groupId ?? '')?.data.hsn || ''}</span>
                  <span>GST Rate</span>
                  <span>:</span>
                  <span>{item.gstApplicable ? `${gstRate ?? 0} %` : 'Not Applicable'}</span>
                </>
              ) : null}
              <span>Standard Cost</span>
              <span>:</span>
              <span>{item.standardCost ? `${formatAmount(item.standardCost)}/${unit}` : ''}</span>
              <span>Standard Selling Price</span>
              <span>:</span>
              <span>{item.standardPrice ? `${formatAmount(item.standardPrice)}/${unit}` : ''}</span>
              <span>MRP</span>
              <span>:</span>
              <span>{item.mrp ? `${formatAmount(item.mrp)}/${unit}` : ''}</span>
            </div>
          </div>
          <div className="t-sq-section">
            <div className="t-sq-caption">Closing Stock</div>
            <div className="t-sq-kv" data-testid="t-sq-closing">
              <span>Quantity</span>
              <span>:</span>
              <span>{formatQty(q.closing.qty, unit, q.decimals)}</span>
              <span>Rate</span>
              <span>:</span>
              <span>{q.closing.rate ? `${formatAmount(q.closing.rate)}/${unit}` : ''}</span>
              <span>Value</span>
              <span>:</span>
              <span>{formatAmount(q.closing.value)}</span>
            </div>
          </div>
          <div className="t-sq-section" data-testid="t-sq-godowns">
            <div className="t-sq-caption">Godown-wise Stock</div>
            {q.godowns.length === 0 ? (
              <div className="t-sq-empty">No stock</div>
            ) : (
              <table className="t-sq-table">
                <thead>
                  <tr>
                    <th>Godown</th>
                    <th className="is-num">Quantity</th>
                    <th className="is-num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {q.godowns.map((g) => (
                    <tr key={g.godownId ?? '-'}>
                      <td>{g.name}</td>
                      <td className="is-num">{formatQty(g.qty, unit, q.decimals)}</td>
                      <td className="is-num">{formatAmount(g.value)}</td>
                    </tr>
                  ))}
                  <tr className="is-total">
                    <td>Total</td>
                    <td className="is-num">{formatQty(q.closing.qty, unit, q.decimals)}</td>
                    <td className="is-num">{formatAmount(q.closing.value)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
          {q.batches.length ? (
            <div className="t-sq-section" data-testid="t-sq-batches">
              <div className="t-sq-caption">Batch-wise Stock</div>
              <table className="t-sq-table">
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th className="is-num">Quantity</th>
                    <th className="is-num">Expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {q.batches.map((b) => (
                    <tr key={b.name || '-'}>
                      <td>{b.label}</td>
                      <td className="is-num">{formatQty(b.closing.qty, unit, q.decimals)}</td>
                      <td className="is-num">{formatDate(b.expiryDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
        <div className="t-sq-col">
          {tradeTable('Last 5 Purchases', q.purchases, 'p', 't-sq-purchases')}
          {tradeTable('Last 5 Sales', q.sales, 's', 't-sq-sales')}
          {books.data.features.priceLevels ? (
            <div className="t-sq-section" data-testid="t-sq-prices">
              <div className="t-sq-caption">Price List</div>
              {q.prices.length === 0 ? (
                <div className="t-sq-empty">No price list</div>
              ) : (
                <table className="t-sq-table">
                  <thead>
                    <tr>
                      <th>Price Level</th>
                      <th className="is-num">From</th>
                      <th className="is-num">Less Than</th>
                      <th className="is-num">Rate</th>
                      <th className="is-num">Disc %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.prices.flatMap((p) =>
                      p.slabs.map((s, i) => (
                        <tr key={`${p.level}-${i}`}>
                          <td>{i === 0 ? p.level : ''}</td>
                          <td className="is-num">{s.fromQty ? formatQty(s.fromQty, '', q.decimals) : ''}</td>
                          <td className="is-num">
                            {s.lessThanQty ? formatQty(s.lessThanQty, '', q.decimals) : ''}
                          </td>
                          <td className="is-num">{formatAmount(s.rate)}</td>
                          <td className="is-num">{s.discount ? formatAmount(s.discount) : ''}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}
          {books.data.features.orders ? (
            <div className="t-sq-section">
              <div className="t-sq-caption">Pending Orders</div>
              <div className="t-sq-kv" data-testid="t-sq-orders">
                <span>Sales Orders</span>
                <span>:</span>
                <span>{formatQty(q.pendingSales, unit, q.decimals)}</span>
                <span>Purchase Orders</span>
                <span>:</span>
                <span>{formatQty(q.pendingPurchase, unit, q.decimals)}</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function exportTable(q: StockQueryResult | null, date: string): ExportTable {
  const rows: ExportTable['rows'] = [];
  if (q) {
    rows.push(['Closing Stock', 'Total', '', q.closing.qty, q.closing.rate, q.closing.value]);
    for (const g of q.godowns) rows.push(['Godown', g.name, '', g.qty, '', g.value]);
    for (const b of q.batches)
      rows.push(['Batch', b.label, b.expiryDate ?? '', b.closing.qty, b.closing.rate, b.closing.value]);
    for (const p of q.purchases) rows.push(['Purchase', p.party, p.date, p.qty, p.rate, p.amount]);
    for (const s of q.sales) rows.push(['Sale', s.party, s.date, s.qty, s.rate, s.amount]);
    for (const p of q.prices)
      for (const s of p.slabs)
        rows.push([
          `Price: ${p.level}`,
          `${s.fromQty ?? 0} to ${s.lessThanQty ?? ''}`,
          p.from,
          '',
          s.rate,
          s.discount ?? '',
        ]);
    rows.push(['Pending Sales Orders', '', '', q.pendingSales, '', '']);
    rows.push(['Pending Purchase Orders', '', '', q.pendingPurchase, '', '']);
  }
  return {
    title: `Stock Query — ${q?.name ?? ''}`,
    subtitle: `as on ${formatDate(date)}`,
    columns: ['Section', 'Particulars', 'Date', 'Quantity', 'Rate', 'Value'],
    rows,
  };
}
