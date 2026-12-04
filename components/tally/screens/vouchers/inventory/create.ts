'use client';

/**
 * Alt+C from the item / godown lists of an inventory voucher: opens the
 * inventory-masters "Creation (Secondary)" dialog and resolves with the id of
 * the new master (null when the user pressed Esc).
 */
import type { TallyApp } from '../../../core/app';
import { openInventoryMasterCreateDialog } from '../../inventory-masters/quick-create';

export async function createInventoryMaster(
  app: TallyApp,
  kind: 'stockItem' | 'godown',
  typed: string,
): Promise<string | null> {
  const result: unknown = await openInventoryMasterCreateDialog(app, kind, typed);
  if (typeof result === 'string') return result || null;
  if (
    result &&
    typeof result === 'object' &&
    'id' in result &&
    typeof (result as { id: unknown }).id === 'string'
  ) {
    return (result as { id: string }).id;
  }
  return null;
}
