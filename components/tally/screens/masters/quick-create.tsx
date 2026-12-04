'use client';

/**
 * Quick creation of masters from anywhere (Alt+C in a "List of …" field):
 *
 *   const id = await openMasterCreateDialog(app, 'ledger', typedText, { groupId });
 *
 * Opens "<Master> Creation (Secondary)" over the dimmed screen; Ctrl+A / Accept
 * saves and resolves with the new record id, Esc resolves undefined.
 *
 * Accounting masters (group, ledger, voucherType, currency, costCategory,
 * costCentre, budget, scenario) are registered here. Other areas can register
 * their own creation form with registerMasterDialog(kind, Form) — the Form gets
 * { host, initialName, defaults } and must call host.done(id) / host.quit().
 */
import type { MasterKind } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';
import {
  hasMasterDialog,
  openMasterCreateDialog as openDialogImpl,
  registerMasterDialog,
  type MasterForm,
  type MasterFormProps,
  type MasterHost,
} from './common';
import { GroupForm } from './GroupForm';
import { LedgerForm } from './LedgerForm';
import { BudgetForm, CostCategoryForm, CostCentreForm, CurrencyForm, ScenarioForm } from './OtherForms';
import { VoucherTypeForm } from './VoucherTypeForm';

registerMasterDialog('group', GroupForm);
registerMasterDialog('ledger', LedgerForm);
registerMasterDialog('voucherType', VoucherTypeForm);
registerMasterDialog('currency', CurrencyForm);
registerMasterDialog('costCategory', CostCategoryForm);
registerMasterDialog('costCentre', CostCentreForm);
registerMasterDialog('budget', BudgetForm);
registerMasterDialog('scenario', ScenarioForm);

/**
 * Open the creation form for `kind` in a dialog and resolve with the new
 * record id (undefined when the user quits with Esc).
 */
export function openMasterCreateDialog(
  app: TallyApp,
  kind: MasterKind,
  initialName?: string,
  defaults?: Record<string, unknown>,
): Promise<string | undefined> {
  return openDialogImpl(app, kind, initialName, defaults);
}

export { hasMasterDialog, registerMasterDialog };
export type { MasterForm, MasterFormProps, MasterHost };
