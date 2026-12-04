'use client';

/**
 * Picks the entry screen for voucher.entry:
 *   - accounting & invoice types (Contra, Payment, Receipt, Journal, Sales, Purchase,
 *     Credit Note, Debit Note, Memorandum, Reversing Journal) → AccountingVoucher
 *   - inventory types (Stock Journal, Physical Stock, Delivery/Receipt Note,
 *     Rejections, Orders, Material In/Out, Manufacturing Journal) → InventoryVoucher
 *   - payroll types (Attendance, Payroll) → the payroll area's screens
 */
import type { VoucherBase } from '@/lib/tally/types';
import { useBooks } from '../../core/app';
import { AccountingVoucher } from './AccountingVoucher';
import { InventoryVoucher } from './InventoryVoucher';
import { AttendanceVoucher, PayrollVoucher } from '../payroll/vouchers';
import { JobWorkVoucher, usesJobWorkEntry } from '../job-work/JobWorkVoucher';
import { GroupVoucherRefused } from '../company-tools/GroupCompany';
import { PosInvoice } from '../company-tools/PosInvoice';

export interface VoucherParams {
  voucherTypeId?: string;
  base?: VoucherBase;
  voucherId?: string;
  date?: string;
  /** Alt+2: copy of this voucher as a new one. */
  duplicateOf?: string;
  /** Alt+I: insert a voucher before this one (same date). */
  insertBefore?: string;
}

export const ACCOUNTING_ENTRY_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Contra',
  'Payment',
  'Receipt',
  'Journal',
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Memorandum',
  'Reversing Journal',
]);

/** Resolve which voucher type a voucher.entry screen is for. */
export function resolveVoucherType(books: ReturnType<typeof useBooks>, params: VoucherParams) {
  if (params.voucherId) {
    const v = books.voucherById.get(params.voucherId);
    if (v) return books.voucherTypes.get(v.data.voucherTypeId);
  }
  if (params.duplicateOf) {
    const v = books.voucherById.get(params.duplicateOf);
    if (v) return books.voucherTypes.get(v.data.voucherTypeId);
  }
  // Alt+I (insert before): the new voucher takes the type of the voucher it goes before.
  if (params.insertBefore) {
    const v = books.voucherById.get(params.insertBefore);
    if (v) return books.voucherTypes.get(v.data.voucherTypeId);
  }
  if (params.voucherTypeId) return books.voucherTypes.get(params.voucherTypeId);
  const base = params.base ?? 'Contra';
  const types = [...books.voucherTypes.values()].filter((t) => t.data.base === base && t.data.isActive);
  return types.find((t) => t.data.name === base) ?? types[0];
}

export function VoucherRouter({ params }: { params: VoucherParams }) {
  const books = useBooks();
  // A Group Company has no vouchers of its own (company-tools).
  if (books.data.groupOf) return <GroupVoucherRefused />;
  const vt = resolveVoucherType(books, params);
  if (!vt) return <div className="t-missing">Voucher type not found.</div>;
  // Sales types with "Use for POS invoicing" open the POS invoice (company-tools).
  if (vt.data.base === 'Sales' && vt.data.usePos && !params.insertBefore)
    return <PosInvoice params={params} voucherTypeId={vt.id} />;
  if (ACCOUNTING_ENTRY_BASES.has(vt.data.base))
    return <AccountingVoucher params={params} voucherTypeId={vt.id} />;
  if (vt.data.base === 'Payroll') return <PayrollVoucher params={params} voucherTypeId={vt.id} />;
  if (vt.data.base === 'Attendance') return <AttendanceVoucher params={params} voucherTypeId={vt.id} />;
  // Job work (F11 "Enable Job Order Processing"): orders and Material In / Out (job-work area).
  if (usesJobWorkEntry(books, vt.data.base, params))
    return <JobWorkVoucher params={params} voucherTypeId={vt.id} />;
  return <InventoryVoucher params={params} voucherTypeId={vt.id} />;
}
