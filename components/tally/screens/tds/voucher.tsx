'use client';

/**
 * TDS / TCS inside accounting vouchers (called from vouchers/accounting/Editor.tsx):
 *
 *  · statLineDefault — Journal / Payment (double entry): picking a TDS ledger fills the TDS
 *    worked out on the expense lines (or on the advance debited to the party).
 *  · openStatDetails — the "TDS Details" / "TCS Details" sub-screen after the amount of a TDS /
 *    TCS line: party, deductee type, PAN, nature and section, thresholds, this voucher's
 *    assessable value, the year's aggregate, the amount not yet deducted, rate and tax.
 *
 * Invoices (Purchase / Sales) are calculated in accounting/logic.ts computeInvoice through
 * lib/tally/engine/tds.ts statInvoiceLine.
 */
import type { Books } from '@/lib/tally/engine/books';
import { isGstLedger } from '@/lib/tally/engine/gst';
import {
  deducteeTypeLabel,
  isStatLedger,
  isTdsLedger,
  isValidPan,
  statDoubleEntry,
  statInvoiceLine,
  type TcsCalc,
  type TdsCalc,
} from '@/lib/tally/engine/tds';
import { formatAmount, round2 } from '@/lib/tally/format';
import type { TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { FieldRow } from '../../ui/Form';
import {
  autoKindOf,
  computeInvoice,
  isDoubleMode,
  isInvoiceMode,
  itemAmount,
  itemLedgerOf,
  resolveSides,
  type Side,
  type VoucherDraft,
} from '../vouchers/accounting/logic';

/** Signed entries (+Dr / −Cr) of the other lines of a double-entry draft. */
function otherEntries(d: VoucherDraft, sides: readonly Side[], key: string) {
  const out: { ledgerId: string | null; amount: number }[] = [];
  d.lines.forEach((l, i) => {
    if (l.key === key || !l.ledgerId) return;
    const side = l.side ?? sides[i];
    out.push({ ledgerId: l.ledgerId, amount: (side === 'Cr' ? -1 : 1) * (l.amount ?? 0) });
  });
  return out;
}

/**
 * Journal / Payment: the amount a newly picked TDS ledger line should start with (the TDS worked
 * out like TallyPrime), or null to keep the usual balancing amount.
 */
export function statLineDefault(
  books: Books,
  d: VoucherDraft,
  sides: readonly Side[],
  key: string,
  ledgerId: string,
): number | null {
  if (!isDoubleMode(d.mode) || !isTdsLedger(books, ledgerId)) return null;
  const r = statDoubleEntry(books, d, ledgerId, otherEntries(d, sides, key));
  return r && r.amount > 0 ? r.amount : null;
}

/** The TDS / TCS calculation behind one line of a draft (for the details sub-screen). */
export function statCalcForLine(books: Books, d: VoucherDraft, key: string): TdsCalc | TcsCalc | null {
  const line = d.lines.find((l) => l.key === key);
  if (!line?.ledgerId || !isStatLedger(books, line.ledgerId)) return null;
  if (isDoubleMode(d.mode)) {
    return statDoubleEntry(books, d, line.ledgerId, otherEntries(d, resolveSides(d), key))?.calc ?? null;
  }
  if (!isInvoiceMode(d.mode)) return null;
  const calc = computeInvoice(books, d);
  const items = d.mode === 'item-invoice' ? d.items.filter((i) => i.stockItemId) : [];
  const rows: { ledgerId: string | null; amount: number }[] = items.map((it) => ({
    ledgerId: itemLedgerOf(d, it),
    amount: itemAmount(it),
  }));
  // Same rows as computeInvoice: taxable = items + manual non-duty rows; gross = all but the % / round-off rows.
  let gross = calc.itemsTotal;
  d.lines.forEach((l, i) => {
    if (!l.ledgerId) return;
    const kind = l.auto ? autoKindOf(books, l.ledgerId) : null;
    if (kind === 'percent' || kind === 'round-off') return;
    gross += calc.lineAmounts[i] ?? 0;
    if (!kind && !isGstLedger(books, l.ledgerId) && autoKindOf(books, l.ledgerId) === null)
      rows.push({ ledgerId: l.ledgerId, amount: calc.lineAmounts[i] ?? 0 });
  });
  return statInvoiceLine(books, d, line.ledgerId, rows, round2(gross))?.calc ?? null;
}

/** "TDS Details" / "TCS Details" sub-screen for a TDS / TCS line (Enter / Esc closes). */
export function openStatDetails(app: TallyApp, books: Books, d: VoucherDraft, key: string): Promise<void> {
  const line = d.lines.find((l) => l.key === key);
  if (!line?.ledgerId || !isStatLedger(books, line.ledgerId)) return Promise.resolve();
  const calc = statCalcForLine(books, d, key);
  const ledgerName = books.ledgers.get(line.ledgerId)?.data.name ?? '';
  const tax = isTdsLedger(books, line.ledgerId) ? 'TDS' : 'TCS';
  return app
    .openDialog<void>((close) => (
      <StatDetails books={books} tax={tax} ledgerName={ledgerName} calc={calc} onClose={() => close()} />
    ))
    .then(() => undefined);
}

const RULE_TEXT: Record<string, string> = {
  single: 'Single transaction above the limit: TDS on this amount',
  aggregate: "The year's total crossed the limit: TDS on every amount not yet deducted",
  'per-month': "The month's rent crossed the limit: TDS on the month's amount not yet deducted",
  excess: 'Tax on the part of the year’s total above the limit',
  'no-threshold': 'No threshold: tax from the first rupee',
  below: 'Within the threshold: no tax yet',
  none: 'Nothing assessable in this voucher',
};

function StatDetails({
  books,
  tax,
  ledgerName,
  calc,
  onClose,
}: {
  books: Books;
  tax: 'TDS' | 'TCS';
  ledgerName: string;
  calc: TdsCalc | TcsCalc | null;
  onClose: () => void;
}) {
  useKeys(
    (k) => {
      if (k.combo === 'Esc' || k.combo === 'Enter' || k.combo === 'Ctrl+A') onClose();
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const LW = '17em';
  const party = calc ? books.ledgers.get(calc.partyId)?.data : undefined;
  const pan = party?.pan && isValidPan(party.pan) ? party.pan.toUpperCase() : '';
  const row = (label: string, value: string, testId?: string) => (
    <FieldRow label={label} labelWidth={LW}>
      <b data-testid={testId}>{value}</b>
    </FieldRow>
  );
  return (
    <DialogFrame title={`${tax} Details`} width={600} onClose={onClose}>
      <div data-testid="t-stat-details">
        {row(`${tax} ledger`, ledgerName)}
        {!calc ? (
          <p className="t-muted">
            {tax === 'TDS'
              ? 'No TDS here: the party is not marked "Is TDS Deductable", or no nature of payment applies.'
              : 'No TCS here: the party is not marked "Is TCS Applicable", or no nature of goods applies.'}
          </p>
        ) : (
          <>
            {row('Party', party?.name ?? '')}
            {row(
              tax === 'TDS' ? 'Deductee type' : 'Collectee type',
              deducteeTypeLabel(
                tax === 'TDS' ? party?.deducteeType : (party?.collecteeType ?? party?.deducteeType),
              ),
            )}
            {row('PAN', pan || `Not available (s.${tax === 'TDS' ? '206AA' : '206CC'} rate)`)}
            {row(
              tax === 'TDS' ? 'Nature of Payment' : 'Nature of Goods',
              `${calc.nature.name} (${calc.nature.section})`,
            )}
            {calc.tax === 'TDS' ? (
              <>
                {row(
                  'Threshold',
                  [
                    calc.nature.thresholdSingle
                      ? `${formatAmount(calc.nature.thresholdSingle)}${calc.nature.thresholdPerMonth ? ' a month' : ' single'}`
                      : '',
                    calc.nature.thresholdAnnual ? `${formatAmount(calc.nature.thresholdAnnual)} a year` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'None',
                )}
                <div className="t-form-section">
                  <div className="t-form-section-title">Calculation</div>
                </div>
                {row('Assessable value (this voucher)', formatAmount(calc.assessable), 't-stat-assessable')}
                {calc.advanceAdjusted
                  ? row('Less: advance already taxed', formatAmount(calc.advanceAdjusted))
                  : null}
                {row('Earlier in the year', formatAmount(calc.aggregateBefore), 't-stat-aggregate')}
                {row('Not yet deducted (earlier)', formatAmount(calc.pendingBefore), 't-stat-pending')}
                {row('TDS on', formatAmount(calc.base), 't-stat-base')}
                {row(
                  'Rate',
                  `${calc.rate} %${calc.rateKind === 'no-pan' ? ' (no PAN, s.206AA)' : calc.rateKind === 'lower-cert' ? ' (lower deduction, s.197)' : ''}`,
                  't-stat-rate',
                )}
                {row('TDS amount', formatAmount(calc.amount), 't-stat-amount')}
                <p className="t-mform-hint" data-testid="t-stat-rule">
                  {RULE_TEXT[calc.rule]}
                </p>
              </>
            ) : (
              <>
                {row('Threshold', calc.nature.threshold ? formatAmount(calc.nature.threshold) : 'None')}
                <div className="t-form-section">
                  <div className="t-form-section-title">Calculation</div>
                </div>
                {row('Sale value (incl. GST)', formatAmount(calc.value), 't-stat-assessable')}
                {calc.nature.aggregateExcess
                  ? row('Earlier in the year', formatAmount(calc.aggregateBefore))
                  : null}
                {row('TCS on', formatAmount(calc.base), 't-stat-base')}
                {row(
                  'Rate',
                  `${calc.rate} %${calc.rateKind === 'no-pan' ? ' (no PAN, s.206CC)' : ''}`,
                  't-stat-rate',
                )}
                {row('TCS amount', formatAmount(calc.amount), 't-stat-amount')}
                <p className="t-mform-hint">{RULE_TEXT[calc.rule]}</p>
              </>
            )}
          </>
        )}
      </div>
    </DialogFrame>
  );
}
