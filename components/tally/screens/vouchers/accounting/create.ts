/**
 * Alt+C from the voucher's lists: create a master on the fly ("<Master> Creation
 * (Secondary)" over the dimmed voucher) and return its id so the field is filled in.
 */
import type { Books } from '@/lib/tally/engine/books';
import type { VoucherBase } from '@/lib/tally/types';
import type { TallyApp } from '../../../core/app';
import { openInventoryMasterCreateDialog } from '../../inventory-masters/quick-create';
import { openMasterCreateDialog } from '../../masters/quick-create';
import type { LedgerRole } from './logic';

/** Group a new ledger starts under, by the list it is created from. */
function defaultGroupName(role: LedgerRole, base: VoucherBase): string | null {
  switch (role) {
    case 'cash-bank':
      return 'Bank Accounts';
    case 'party':
      return base === 'Purchase' || base === 'Debit Note' ? 'Sundry Creditors' : 'Sundry Debtors';
    case 'sales-ledger':
      return 'Sales Accounts';
    case 'purchase-ledger':
      return 'Purchase Accounts';
    case 'invoice-line':
      return 'Duties & Taxes';
    default:
      return null;
  }
}

export async function createLedger(
  app: TallyApp,
  books: Books,
  typed: string,
  role: LedgerRole,
  base: VoucherBase,
): Promise<string | null> {
  const group = defaultGroupName(role, base);
  const groupId = group ? books.groupByName(group)?.id : undefined;
  return (await openMasterCreateDialog(app, 'ledger', typed, groupId ? { groupId } : undefined)) ?? null;
}

export async function createStockItem(app: TallyApp, typed: string): Promise<string | null> {
  return (await openInventoryMasterCreateDialog(app, 'stockItem', typed)) ?? null;
}

export async function createGodown(app: TallyApp, typed: string): Promise<string | null> {
  return (await openInventoryMasterCreateDialog(app, 'godown', typed)) ?? null;
}
