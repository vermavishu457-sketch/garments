/**
 * Screens of the "inventory-masters" area: Stock Group, Stock Category, Stock Item,
 * Unit and Godown — `<kind>.create`, `<kind>.alter {id}`, `<kind>.display {id}`,
 * `<kind>.list` (see core/screens.ts). Merged by screens/registry.ts.
 *
 * Other areas create these masters on the fly with
 * `openInventoryMasterCreateDialog` from './quick-create'.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { INV_KIND_INFO, INV_KINDS } from './logic';
import { SCREEN_COMPONENTS } from './screens';

export const screens: ScreenRegistry = {};
export const gotoEntries: GotoEntry[] = [];

const KEYWORDS: Record<(typeof INV_KINDS)[number], string> = {
  stockGroup: 'inventory stock group item group',
  stockCategory: 'inventory stock category',
  stockItem: 'inventory stock item product goods',
  unit: 'inventory unit uom measure pcs',
  godown: 'inventory godown location warehouse store',
};

for (const kind of INV_KINDS) {
  const { label, plural } = INV_KIND_INFO[kind];
  screens[`${kind}.create`] = {
    title: `${label} Creation`,
    component: SCREEN_COMPONENTS.create(kind),
    needsCompany: true,
  };
  screens[`${kind}.alter`] = {
    title: `${label} Alteration`,
    component: SCREEN_COMPONENTS.alter(kind),
    needsCompany: true,
  };
  screens[`${kind}.display`] = {
    title: `${label} Display`,
    component: SCREEN_COMPONENTS.display(kind),
    needsCompany: true,
  };
  screens[`${kind}.list`] = {
    title: `List of ${plural}`,
    component: SCREEN_COMPONENTS.list(kind),
    needsCompany: true,
  };
}

for (const kind of INV_KINDS) {
  const { label, plural } = INV_KIND_INFO[kind];
  gotoEntries.push(
    {
      label: `Create ${label}`,
      group: 'Inventory Masters',
      screen: `${kind}.create`,
      keywords: `${KEYWORDS[kind]} new`,
    },
    {
      label: `Alter ${label}`,
      group: 'Inventory Masters',
      screen: 'master.pick',
      params: { kind, target: 'alter' },
      keywords: `${KEYWORDS[kind]} edit modify`,
    },
    {
      label: `Display ${label}`,
      group: 'Inventory Masters',
      screen: 'master.pick',
      params: { kind, target: 'display' },
      keywords: `${KEYWORDS[kind]} view`,
    },
    {
      label: `List of ${plural}`,
      group: 'Inventory Masters',
      screen: `${kind}.list`,
      keywords: `${KEYWORDS[kind]} list chart`,
    },
  );
}
