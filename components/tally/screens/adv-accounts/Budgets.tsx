'use client';

/**
 * report.budgets { budgetId?, from?, to? }
 *
 * Without a budget: "Name of Budget" + List of Budgets (Alt+C creates one).
 * With one: Budget Variance — the budget's group and ledger lines with Budget,
 * Actuals (for the period), Variance and Variance % (on Closing Balance or on Nett
 * Transactions, per line). Enter drills to Group Summary / Ledger Vouchers.
 * F4 changes the budget; F2 the period (default: the budget's own period).
 * Feature-gated on F11 "Maintain Budgets and Scenarios".
 */
import { useMemo } from 'react';
import { formatAmount } from '@/lib/tally/format';
import { useBooks, useButtons, useList, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { pickFromList } from '../reports-books/common';
import { Caption, ContextBar, dc, FeatureOff, PickMaster, useAdvPeriod, useFeatureOn } from './common';
import { budgetVariance, type BudgetVarianceRow } from './logic';

export interface BudgetParams {
  budgetId?: string | null;
  from?: string;
  to?: string;
}

const TYPE_LABEL = { 'on-closing': 'On Closing Balance', 'on-nett': 'On Nett Transactions' } as const;

export function Budgets({ params }: { params: BudgetParams }) {
  const on = useFeatureOn('budgets');
  const app = useTally();
  if (!on) return <FeatureOff title="Budgets" feature="budgets" />;
  const budget = params.budgetId ? app.store.get<'budget'>(params.budgetId) : undefined;
  if (!budget || budget.deleted) return <PickBudget />;
  return <BudgetVariance key={budget.id} params={params} />;
}

function PickBudget() {
  const nav = useNav();
  const budgets = useList('budget');
  const options = useMemo(
    () =>
      budgets.map((b) => ({ id: b.id, label: b.data.name })).sort((a, b) => a.label.localeCompare(b.label)),
    [budgets],
  );
  return (
    <PickMaster
      label="Name of Budget"
      title="List of Budgets"
      options={options}
      createScreen="budget.create"
      emptyText="No budgets yet. Press Alt+C to create one."
      onPick={(id) => nav.replace('report.budgets', { budgetId: id })}
      testId="t-aa-pick-budget"
    />
  );
}

function pctText(p: number | null): string {
  if (p === null) return '';
  return `${formatAmount(p)} %`;
}

function BudgetVariance({ params }: { params: BudgetParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const budgets = useList('budget');
  const budget = budgets.find((b) => b.id === params.budgetId)!;
  const period = useAdvPeriod(params, budget ? { from: budget.data.from, to: budget.data.to } : null);
  const list = useMemo<BudgetVarianceRow[]>(
    () => (budget ? budgetVariance(books, budget.data, period.from, period.to) : []),
    [books, budget, period.from, period.to],
  );

  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'budget', label: 'Budget', width: 150, align: 'right' },
    { key: 'actual', label: 'Actuals', width: 150, align: 'right' },
    { key: 'variance', label: 'Variance', width: 150, align: 'right' },
    { key: 'pct', label: 'Variance %', width: 100, align: 'right' },
  ];
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const kind of ['group', 'ledger'] as const) {
      const part = list.filter((r) => r.kind === kind);
      if (!part.length) continue;
      out.push({
        key: `h-${kind}`,
        cells: { name: kind === 'group' ? 'Budgets of Groups' : 'Budgets of Ledgers' },
        className: 't-aa-section',
      });
      for (const r of part) {
        out.push({
          key: r.key,
          level: 1,
          cells: {
            name: (
              <>
                {r.name} <span className="t-rb-tag">({TYPE_LABEL[r.type]})</span>
              </>
            ),
            budget: dc(r.budget),
            actual: dc(r.actual),
            variance: dc(r.variance),
            pct: pctText(r.variancePct),
          },
          onEnter: () =>
            r.kind === 'group'
              ? nav.push('report.group-summary', { groupId: r.refId, from: period.from, to: period.to })
              : nav.push('report.ledger-vouchers', { ledgerId: r.refId, from: period.from, to: period.to }),
        });
      }
    }
    return out;
  }, [list, nav, period.from, period.to]);

  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      const options = budgets
        .map((b) => ({ id: b.id, label: b.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label));
      void pickFromList(app, {
        heading: 'Name of Budget',
        listTitle: 'List of Budgets',
        options,
        initialId: budget?.id,
      }).then((id) => id && nav.replace('report.budgets', { budgetId: id }));
      return true;
    }
    if (k.combo === 'Ctrl+Enter' && budget) {
      nav.push('budget.alter', { id: budget.id });
      return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Budget' },
  ]);
  useReportExport(() => ({
    title: `Budget Variance: ${budget?.data.name ?? ''}`,
    subtitle: period.text,
    columns: ['Particulars', 'Type of Budget', 'Budget', 'Actuals', 'Variance', 'Variance %'],
    rows: list.map((r) => [
      r.name,
      TYPE_LABEL[r.type],
      dc(r.budget),
      dc(r.actual),
      dc(r.variance),
      r.variancePct,
    ]),
  }));

  return (
    <div className="t-aa-screen" data-testid="t-aa-budget-variance">
      <ContextBar
        left={
          <>
            Budget: <b data-testid="t-aa-budget-name">{budget?.data.name ?? ''}</b>
          </>
        }
        right={<span className="t-aa-note">Variance = Actuals − Budget</span>}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={period.text} />}
        emptyText="This budget has no group or ledger lines. Alter it (Ctrl+Enter) to add them."
        testId="t-aa-budget-table"
      />
    </div>
  );
}
