/**
 * Screens of the "masters" area (accounting masters). Merged by screens/registry.ts.
 *
 *   <kind>.create  {name?, defaults?}   <kind>.alter {id}   <kind>.display {id}   <kind>.list
 *   kind ∈ group, ledger, voucherType, currency, costCategory, costCentre, budget, scenario
 *
 * Quick creation from other screens: openMasterCreateDialog() in ./quick-create.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import {
  BudgetList,
  CostCategoryList,
  CostCentreList,
  CurrencyList,
  GroupList,
  LedgerList,
  ScenarioList,
  VoucherTypeList,
} from './ChartList';
import type { MasterForm } from './common';
import { GroupForm } from './GroupForm';
import { LedgerForm } from './LedgerForm';
import { KIND_LABEL, type AccountingMasterKind } from './logic';
import { makeKindScreens } from './MasterScreens';
import { BudgetForm, CostCategoryForm, CostCentreForm, CurrencyForm, ScenarioForm } from './OtherForms';
import './quick-create';
import { VoucherTypeForm } from './VoucherTypeForm';

const FORMS: Record<AccountingMasterKind, MasterForm> = {
  group: GroupForm,
  ledger: LedgerForm,
  voucherType: VoucherTypeForm,
  currency: CurrencyForm,
  costCategory: CostCategoryForm,
  costCentre: CostCentreForm,
  budget: BudgetForm,
  scenario: ScenarioForm,
};

const LISTS: Record<AccountingMasterKind, ScreenRegistry[string]['component']> = {
  group: GroupList,
  ledger: LedgerList,
  voucherType: VoucherTypeList,
  currency: CurrencyList,
  costCategory: CostCategoryList,
  costCentre: CostCentreList,
  budget: BudgetList,
  scenario: ScenarioList,
};

const KINDS = Object.keys(FORMS) as AccountingMasterKind[];

export const screens: ScreenRegistry = Object.fromEntries(
  KINDS.flatMap((kind) => {
    const s = makeKindScreens(kind, FORMS[kind]);
    const label = KIND_LABEL[kind].one;
    return [
      [`${kind}.create`, { title: `${label} Creation`, component: s.create, needsCompany: true }],
      [`${kind}.alter`, { title: `${label} Alteration`, component: s.alter, needsCompany: true }],
      [`${kind}.display`, { title: `${label} Display`, component: s.display, needsCompany: true }],
      [`${kind}.list`, { title: 'Chart of Accounts', component: LISTS[kind], needsCompany: true }],
    ];
  }),
);

const KEYWORDS: Partial<Record<AccountingMasterKind, string>> = {
  group: 'account head',
  ledger: 'account party customer supplier bank tax',
  voucherType: 'voucher numbering series',
  currency: 'forex foreign exchange',
  costCategory: 'cost',
  costCentre: 'cost department',
  budget: 'budget',
  scenario: 'scenario provisional',
};

export const gotoEntries: GotoEntry[] = KINDS.flatMap((kind) => {
  const { one, many } = KIND_LABEL[kind];
  const kw = KEYWORDS[kind] ?? '';
  return [
    {
      label: `Create ${one}`,
      group: 'Accounting Masters',
      screen: `${kind}.create`,
      keywords: `new master ${kw}`,
    },
    {
      label: `Alter ${one}`,
      group: 'Accounting Masters',
      screen: 'master.pick',
      params: { kind, target: 'alter' },
      keywords: `edit modify master ${kw}`,
    },
    {
      label: `Display ${one}`,
      group: 'Accounting Masters',
      screen: 'master.pick',
      params: { kind, target: 'display' },
      keywords: `view master ${kw}`,
    },
    {
      label: `Chart of Accounts: ${many}`,
      group: 'Accounting Masters',
      screen: `${kind}.list`,
      keywords: `list of ${many.toLowerCase()} ${kw}`,
    },
  ];
});
