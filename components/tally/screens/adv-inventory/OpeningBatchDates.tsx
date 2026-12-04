'use client';

/**
 * Stock Item form: dates of the opening batch (batch-wise items that track the date of
 * manufacture / use expiry dates), under the Opening Balance line.
 */
import type { StockItem } from '@/lib/tally/types';
import { DateInput } from '../../ui/Form';
import './adv-inventory.css';

export function OpeningBatchDates({
  item,
  batches,
  booksFrom,
  onChange,
}: {
  item: Pick<
    StockItem,
    'batchWise' | 'trackMfgDate' | 'useExpiry' | 'openingQty' | 'openingMfgDate' | 'openingExpiryDate'
  >;
  /** Company feature "Enable Batches". */
  batches: boolean;
  /** Books beginning (reference for partly typed dates). */
  booksFrom: string;
  onChange: (patch: Partial<StockItem>) => void;
}) {
  if (!batches || !item.batchWise || !item.openingQty || !(item.trackMfgDate || item.useExpiry)) return null;
  return (
    <div className="t-adv-batch t-adv-open-batch" data-testid="t-inv-open-batch-dates">
      <span className="t-adv-batch-lbl">Opening batch</span>
      {item.trackMfgDate ? (
        <span className="t-adv-batch-date">
          <span className="t-adv-batch-lbl">Mfg Dt</span>
          <span className="t-adv-batch-colon">:</span>
          <DateInput
            bare
            label="Opening batch mfg date"
            value={item.openingMfgDate ?? null}
            reference={booksFrom}
            required={false}
            onChange={(d) => onChange({ openingMfgDate: d })}
            testId="t-inv-open-mfg"
          />
        </span>
      ) : null}
      {item.useExpiry ? (
        <span className="t-adv-batch-date">
          <span className="t-adv-batch-lbl">Expiry</span>
          <span className="t-adv-batch-colon">:</span>
          <DateInput
            bare
            label="Opening batch expiry date"
            value={item.openingExpiryDate ?? null}
            reference={booksFrom}
            required={false}
            onChange={(d) => onChange({ openingExpiryDate: d })}
            testId="t-inv-open-expiry"
          />
        </span>
      ) : null}
    </div>
  );
}
