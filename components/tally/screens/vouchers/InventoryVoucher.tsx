'use client';

/**
 * Inventory voucher entry (rendered by VoucherRouter for every non-accounting
 * base): Stock Journal, Manufacturing Journal, Physical Stock, Delivery Note,
 * Receipt Note, Rejections In/Out, Material In/Out, Sales/Purchase Order.
 *
 * After a voucher is accepted in creation mode the form is mounted afresh for
 * the next voucher (same type and date, next number) — TallyPrime behaviour.
 */
import { useState } from 'react';
import type { ISODate } from '@/lib/tally/types';
import { useBooks } from '../../core/app';
import { InventoryForm } from './inventory/InventoryForm';
import { inventoryInfo } from './inventory/model';
import type { VoucherParams } from './VoucherRouter';

export function InventoryVoucher({
  params,
  voucherTypeId,
}: {
  params: VoucherParams;
  voucherTypeId: string;
}) {
  const books = useBooks();
  const [round, setRound] = useState<{ n: number; date: ISODate | null }>({ n: 0, date: null });
  const vt = books.voucherTypes.get(voucherTypeId);
  const meta = vt ? inventoryInfo(vt.data.base) : undefined;

  if (!vt || !meta) {
    return (
      <div className="t-missing" data-testid="t-ivch-unsupported">
        <p>{vt ? `${vt.data.name} vouchers cannot be entered here.` : 'Voucher type not found.'}</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  if (params.voucherId && !books.voucherById.has(params.voucherId)) {
    return (
      <div className="t-missing" data-testid="t-ivch-missing">
        <p>This voucher no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }

  // The first form uses the screen params (alteration / duplicate / date); later ones are blank vouchers.
  const formParams: VoucherParams = round.n === 0 ? params : { voucherTypeId, date: round.date ?? undefined };
  return (
    <InventoryForm
      key={`${voucherTypeId}|${round.n}`}
      params={formParams}
      voucherTypeId={voucherTypeId}
      onSaved={(date) => setRound((r) => ({ n: r.n + 1, date }))}
    />
  );
}
