'use client';

/**
 * "Bank Allocations for : <bank ledger>" sub-screen (TallyPrime payment-cheque):
 *
 *   Transaction Type                                          Amount
 *   Cheque/DD                                              10,000.00
 *     Inst No.  : 004518          Inst Date : 31-Jul-24
 *     Bank Date : (blank until reconciled)
 *
 * Enter on the last field accepts; Ctrl+A accepts; Esc cancels.
 */
import { useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount } from '@/lib/tally/format';
import type { ISODate, LedgerEntry } from '@/lib/tally/types';
import { useTally } from '../../../core/app';
import { keyDispatcher } from '../../../core/keys';
import { TextInput, TForm } from '../../../ui/Form';
import { OptionalDateInput, PopupSelect, SubBar, SubScreen, type PopOption } from './cells';

export type BankFields = Pick<
  LedgerEntry,
  'transactionType' | 'instrumentNo' | 'instrumentDate' | 'bankDate'
>;

export interface BankAllocationInput {
  books: Books;
  ledgerId: string;
  amount: number;
  existing?: Partial<LedgerEntry>;
  /** Default instrument date (the voucher date); falls back to the current date. */
  voucherDate?: ISODate;
}

type TxType = NonNullable<LedgerEntry['transactionType']>;

export const TRANSACTION_TYPE_LABEL: Record<TxType, string> = {
  cheque: 'Cheque/DD',
  'e-fund-transfer': 'e-Fund Transfer',
  cash: 'Cash',
  others: 'Others',
};

const TX_OPTIONS: PopOption[] = [
  { id: 'cheque', label: 'Cheque/DD' },
  { id: 'e-fund-transfer', label: 'e-Fund Transfer' },
  { id: 'others', label: 'Others' },
];

export function BankAllocationDialog({
  input,
  onDone,
}: {
  input: BankAllocationInput;
  onDone: (result: BankFields | undefined) => void;
}) {
  const app = useTally();
  const ledger = input.books.ledgers.get(input.ledgerId);
  const ref = input.voucherDate ?? app.date;
  const [initial] = useState(() => ({
    type: (input.existing?.transactionType ?? 'cheque') as TxType,
    instNo: input.existing?.instrumentNo ?? '',
    instDate: input.existing?.instrumentDate ?? ref,
    bankDate: input.existing?.bankDate ?? null,
  }));
  const [type, setType] = useState<TxType>(initial.type);
  const [instNo, setInstNo] = useState(initial.instNo);
  const [instDate, setInstDate] = useState<ISODate | null>(initial.instDate);
  const [bankDate, setBankDate] = useState<ISODate | null>(initial.bankDate);
  const dirty =
    type !== initial.type ||
    instNo !== initial.instNo ||
    instDate !== initial.instDate ||
    bankDate !== initial.bankDate;

  const options = type === 'cash' ? [...TX_OPTIONS, { id: 'cash', label: 'Cash' }] : TX_OPTIONS;
  const accept = () => {
    onDone({
      transactionType: type,
      instrumentNo: instNo.trim() || undefined,
      instrumentDate: instDate ?? undefined,
      bankDate: bankDate ?? null,
    });
  };
  const quit = async () => {
    if (dirty && !(await app.confirm('Quit?'))) return;
    onDone(undefined);
  };
  const instLabel = type === 'e-fund-transfer' ? 'UTR/Inst No.' : 'Inst No.';

  return (
    <SubScreen
      title="Bank Allocations"
      width={640}
      onClose={() => void quit()}
      testId="t-bankalloc"
      heading={
        <>
          <div>
            Bank Allocations for : <b>{ledger?.data.name ?? ''}</b>
          </div>
          <div>
            For : <b>{formatAmount(Math.abs(input.amount))}</b>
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
        <div className="t-x-grid t-x-bank" role="table" aria-label="Bank allocations">
          <div className="t-x-grid-head" role="row">
            <span>Transaction Type</span>
            <span className="t-num">Amount</span>
          </div>
          <div className="t-x-grid-row" role="row">
            <span>
              <PopupSelect
                label="Transaction Type"
                title="Transaction Types"
                value={type}
                options={options}
                required
                popupWidth={200}
                testId="t-bank-type"
                onChange={(v) => v && setType(v as TxType)}
              />
            </span>
            <span className="t-num">
              <b>{formatAmount(Math.abs(input.amount))}</b>
            </span>
          </div>
          <div className="t-x-bank-sub">
            <label className="t-x-sub-field">
              <span className="t-x-sub-label">{instLabel}</span>
              <span className="t-colon">:</span>
              <TextInput
                bare
                label={instLabel}
                value={instNo}
                onChange={setInstNo}
                testId="t-bank-instno"
                maxLength={30}
              />
            </label>
            <label className="t-x-sub-field">
              <span className="t-x-sub-label">Inst Date</span>
              <span className="t-colon">:</span>
              <OptionalDateInput
                label="Inst Date"
                value={instDate}
                onChange={setInstDate}
                reference={ref}
                testId="t-bank-instdate"
              />
            </label>
            <label className="t-x-sub-field">
              <span className="t-x-sub-label">Bank Date</span>
              <span className="t-colon">:</span>
              <OptionalDateInput
                label="Bank Date"
                value={bankDate}
                onChange={setBankDate}
                reference={ref}
                testId="t-bank-bankdate"
              />
            </label>
          </div>
        </div>
        <SubBar
          items={[
            { keyLabel: 'Q', label: 'Quit', onClick: () => void quit() },
            { keyLabel: 'A', label: 'Accept', onClick: () => keyDispatcher.press('Ctrl+A') },
          ]}
        />
      </TForm>
    </SubScreen>
  );
}
