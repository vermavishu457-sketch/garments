'use client';

/**
 * CONTRACT between the voucher entry screen and its sub-screens. The
 * "voucher extras" agent implements these (keep the signatures); the entry
 * screens call them. Each opens a modal via app.openDialog and resolves with the
 * result, or undefined when the user pressed Esc.
 *
 * Sign conventions: bill and cost allocations are returned signed like the
 * ledger line they belong to (+Dr / −Cr) and always total the line amount.
 */
import type { TallyApp } from '../../core/app';
import type { Books } from '@/lib/tally/engine/books';
import type {
  BillAllocation,
  CostAllocation,
  ISODate,
  LedgerEntry,
  TallyRecord,
  Voucher,
} from '@/lib/tally/types';
import { BankAllocationDialog } from './extras/BankAllocation';
import { BillAllocationDialog } from './extras/BillAllocation';
import { CostAllocationDialog } from './extras/CostAllocation';
import { PartyDetailsDialog } from './extras/PartyDetails';
import { PrintPreview } from './extras/PrintVoucher';
import './extras/extras.css';

export { buildInvoice, isInvoiceBase } from './extras/PrintVoucher';
export { defaultParty } from './extras/PartyDetails';

/**
 * Bill-wise Details for <ledger> (New Ref / Agst Ref / Advance / On Account).
 * `invoice: true` (optional) always starts with one New Ref named after the voucher
 * number; otherwise a line that settles bills of the other side starts as Agst Ref.
 */
export async function openBillAllocation(
  app: TallyApp,
  input: {
    books: Books;
    ledgerId: string;
    amount: number;
    existing?: BillAllocation[];
    voucherDate: ISODate;
    voucherNumber: string;
    voucherId?: string;
    invoice?: boolean;
  },
): Promise<BillAllocation[] | undefined> {
  return app.openDialog<BillAllocation[]>((close) => (
    <BillAllocationDialog input={input} onDone={(r) => close(r)} />
  ));
}

/** Cost Allocations for <ledger>. */
export async function openCostAllocation(
  app: TallyApp,
  input: { books: Books; ledgerId: string; amount: number; existing?: CostAllocation[] },
): Promise<CostAllocation[] | undefined> {
  return app.openDialog<CostAllocation[]>((close) => (
    <CostAllocationDialog input={input} onDone={(r) => close(r)} />
  ));
}

/** Bank Allocations (transaction type, instrument no/date, bank date) for bank ledgers. */
export async function openBankAllocation(
  app: TallyApp,
  input: {
    books: Books;
    ledgerId: string;
    amount: number;
    existing?: Partial<LedgerEntry>;
    voucherDate?: ISODate;
  },
): Promise<
  Pick<LedgerEntry, 'transactionType' | 'instrumentNo' | 'instrumentDate' | 'bankDate'> | undefined
> {
  return app.openDialog<
    Pick<LedgerEntry, 'transactionType' | 'instrumentNo' | 'instrumentDate' | 'bankDate'>
  >((close) => <BankAllocationDialog input={input} onDone={(r) => close(r)} />);
}

/** Party Details (buyer, consignee, dispatch/order details) for invoices — "I: More Details" / Alt+I in TallyPrime. */
export async function openPartyDetails(
  app: TallyApp,
  input: { books: Books; voucher: Voucher },
): Promise<Pick<Voucher, 'party' | 'dispatch'> | undefined> {
  return app.openDialog<Pick<Voucher, 'party' | 'dispatch'>>((close) => (
    <PartyDetailsDialog input={input} onDone={(r) => close(r)} />
  ));
}

/** Print / print-preview a voucher (invoice layout for Sales/Purchase, voucher layout otherwise). */
export function printVoucher(app: TallyApp, books: Books, voucher: TallyRecord<'voucher'>): void {
  void app.openDialog((close) => <PrintPreview books={books} voucher={voucher} onClose={() => close()} />);
}
