'use client';

/**
 * "Cost Allocations for : <ledger>" sub-screen.
 *
 *   Cost Category | Cost Centre | Amount
 *
 * The Cost Category column is skipped when the company has only one category.
 * Each new line starts with the amount still to allocate; when the lines total
 * the ledger amount the sub-screen accepts by itself. Alt+C in the Cost Centre
 * list creates a centre on the fly. Amounts are returned signed like the line.
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { CostAllocation, TallyRecord } from '@/lib/tally/types';
import { useTally } from '../../../core/app';
import { keyDispatcher, PRIORITY, useKeys } from '../../../core/keys';
import { AmountInput, TForm } from '../../../ui/Form';
import { PopupSelect, SubBar, SubScreen, type PopOption } from './cells';

export interface CostAllocationInput {
  books: Books;
  ledgerId: string;
  amount: number;
  existing?: CostAllocation[];
}

interface Row {
  key: string;
  categoryId: string | null;
  centreId: string | null;
  amount: number | null;
}

export function CostAllocationDialog({
  input,
  onDone,
}: {
  input: CostAllocationInput;
  onDone: (result: CostAllocation[] | undefined) => void;
}) {
  const app = useTally();
  const { books, ledgerId } = input;
  const target = round2(input.amount);
  const sign = target < 0 ? -1 : 1;
  const total = Math.abs(target);
  const ledger = books.ledgers.get(ledgerId);
  // Centres created here appear at once (books is a snapshot taken when the sub-screen opened).
  const [created, setCreated] = useState<TallyRecord<'costCentre'>[]>([]);

  const categories = useMemo(
    () => [...books.costCategories.values()].sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [books],
  );
  const centres = useMemo(
    () => [...books.costCentres.values(), ...created].sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [books, created],
  );
  const primaryCategory = categories.find((c) => c.data.reserved) ?? categories[0];
  const singleCategory = categories.length <= 1;
  const categoryOptions = useMemo<PopOption[]>(
    () => categories.map((c) => ({ id: c.id, label: c.data.name })),
    [categories],
  );

  const [initial] = useState<Row[]>(() =>
    input.existing?.length
      ? input.existing.map((a) => ({
          key: newId(),
          categoryId: books.costCentres.get(a.costCentreId)?.data.categoryId ?? primaryCategory?.id ?? null,
          centreId: a.costCentreId,
          amount: Math.abs(a.amount) || null,
        }))
      : [{ key: newId(), categoryId: primaryCategory?.id ?? null, centreId: null, amount: total || null }],
  );
  const [rows, setRows] = useState<Row[]>(initial);
  const allocated = round2(rows.reduce((s, r) => s + (r.amount ?? 0), 0));
  const remaining = round2(total - allocated);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const focusRow = (i: number) =>
    document.querySelector<HTMLElement>(`[data-costrow="${i}"] [data-tfield]`)?.focus();

  const centreOptions = (categoryId: string | null): PopOption[] => {
    const list = centres.filter((c) => !categoryId || c.data.categoryId === categoryId);
    return list.map((c) => ({
      id: c.id,
      label: c.data.name,
      sub: c.data.parentId ? books.costCentres.get(c.data.parentId)?.data.name : undefined,
    }));
  };

  const createCentre = async (typed: string, categoryId: string | null): Promise<string | null> => {
    const name = typed.trim();
    if (!name) {
      app.notify('Type the name of the new Cost Centre, then press Alt+C', 'error');
      return null;
    }
    if (centres.some((c) => c.data.name.toLowerCase() === name.toLowerCase())) {
      app.notify(`Cost Centre "${name}" already exists`, 'error');
      return null;
    }
    const category = categoryId ?? primaryCategory?.id;
    if (!category) {
      app.notify('Create a Cost Category first', 'error');
      return null;
    }
    if (!(await app.confirm(`Create Cost Centre "${name}"?`))) return null;
    const rec = app.store.put<'costCentre'>({
      id: newId(),
      companyId: books.companyId,
      kind: 'costCentre',
      deleted: false,
      updatedAt: '',
      data: { name, categoryId: category, parentId: null },
    });
    setCreated((c) => [...c, rec]);
    return rec.id;
  };

  const accept = () => {
    if (remaining === 0) {
      onDone(
        rows
          .filter((r) => r.centreId && r.amount)
          .map((r) => ({ costCentreId: r.centreId!, amount: round2((r.amount ?? 0) * sign) })),
      );
      return;
    }
    if (remaining < 0) {
      app.notify(`Allocated ${formatAmount(allocated)} is more than ${formatAmount(total)}`, 'error');
      return false;
    }
    const last = rows[rows.length - 1];
    const idx = rows.length;
    flushSync(() =>
      setRows([
        ...rows,
        {
          key: newId(),
          categoryId: last?.categoryId ?? primaryCategory?.id ?? null,
          centreId: null,
          amount: remaining,
        },
      ]),
    );
    focusRow(idx);
    return false;
  };

  const quit = async () => {
    if (dirty && !(await app.confirm('Quit?'))) return;
    onDone(undefined);
  };

  const removeLine = () => {
    const rowEl = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-costrow]');
    if (!rowEl) return;
    const i = Number(rowEl.dataset.costrow);
    if (rows.length === 1) {
      flushSync(() =>
        setRows([
          { key: newId(), categoryId: primaryCategory?.id ?? null, centreId: null, amount: total || null },
        ]),
      );
      focusRow(0);
      return;
    }
    flushSync(() => setRows(rows.filter((_, j) => j !== i)));
    focusRow(Math.min(i, rows.length - 2));
  };

  useKeys(
    (k) => {
      if (k.combo === 'Ctrl+A' && remaining !== 0) {
        app.notify(
          `Amount not fully allocated: ${formatAmount(remaining)} remaining of ${formatAmount(total)}`,
          'error',
        );
        return true;
      }
      if (k.combo === 'Ctrl+D') {
        removeLine();
        return true;
      }
      return false;
    },
    { priority: PRIORITY.form + 1 },
  );

  return (
    <SubScreen
      title="Cost Allocations"
      width={720}
      onClose={() => void quit()}
      testId="t-costalloc"
      heading={
        <>
          <div>
            Cost Allocations for : <b>{ledger?.data.name ?? ''}</b>
          </div>
          <div>
            Up to :{' '}
            <b>{`${books.data.currencySymbol || '₹'} ${formatAmount(total)} ${target < 0 ? 'Cr' : 'Dr'}`}</b>
          </div>
        </>
      }
    >
      <TForm
        onAccept={accept}
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        confirmAccept={false}
        className="t-x-form"
      >
        <div className="t-x-grid t-x-costs" role="table" aria-label="Cost allocations">
          <div className="t-x-grid-head" role="row">
            <span>Cost Category</span>
            <span>Cost Centre</span>
            <span className="t-num">Amount</span>
          </div>
          {rows.map((r, i) => (
            <div key={r.key} className="t-x-grid-row" role="row" data-costrow={i}>
              <span>
                {singleCategory ? (
                  <span className="t-x-static">{primaryCategory?.data.name ?? ''}</span>
                ) : (
                  <PopupSelect
                    label="Cost Category"
                    title="List of Cost Categories"
                    value={r.categoryId}
                    options={categoryOptions}
                    required
                    testId={`t-cost-cat-${i}`}
                    onChange={(v) =>
                      update(i, { categoryId: v, centreId: v === r.categoryId ? r.centreId : null })
                    }
                  />
                )}
              </span>
              <span>
                <PopupSelect
                  label="Cost Centre"
                  title="List of Cost Centres"
                  value={r.centreId}
                  options={centreOptions(r.categoryId)}
                  required
                  emptyText="No cost centres — type a name and press Alt+C"
                  onCreate={(typed) => createCentre(typed, r.categoryId)}
                  testId={`t-cost-centre-${i}`}
                  onChange={(v) => update(i, { centreId: v })}
                />
              </span>
              <span>
                <AmountInput
                  bare
                  label="Amount"
                  value={r.amount}
                  required
                  testId={`t-cost-amount-${i}`}
                  onChange={(v) => update(i, { amount: v === null ? null : Math.abs(v) })}
                />
              </span>
            </div>
          ))}
          <div className="t-x-grid-total" role="row">
            <span />
            <span className="t-muted">{remaining !== 0 ? `Pending: ${formatAmount(remaining)}` : ''}</span>
            <span className="t-num" data-testid="t-cost-total">
              <b>{formatAmount(allocated)}</b>
            </span>
          </div>
        </div>
        <SubBar
          items={[
            { keyLabel: 'Q', label: 'Quit', onClick: () => void quit() },
            { keyLabel: 'A', label: 'Accept', onClick: () => keyDispatcher.press('Ctrl+A') },
            { keyLabel: 'D', label: 'Remove Line', onClick: removeLine },
          ]}
        />
      </TForm>
    </SubScreen>
  );
}
