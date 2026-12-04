import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { Gateway } from './Gateway';
import type { MasterKind } from '@/lib/tally/types';
import { kindInfo, MasterPick, MastersAlter, MastersChart, MastersCreate } from './MastersMenu';

export const screens: ScreenRegistry = {
  gateway: { title: 'Gateway of Tally', component: Gateway },
  'masters.create': { title: 'Master Creation', component: MastersCreate, needsCompany: true },
  'masters.alter': { title: 'Master Alteration', component: MastersAlter, needsCompany: true },
  'masters.chart': { title: 'Chart of Accounts', component: MastersChart, needsCompany: true },
  'master.pick': {
    // "Ledger Alteration" / "Stock Item Display" while the master is being chosen (like TallyPrime).
    title: (p: { kind?: MasterKind; target?: string }) =>
      `${(p.kind && kindInfo(p.kind)?.label) || 'Master'} ${p.target === 'display' ? 'Display' : 'Alteration'}`,
    component: MasterPick,
    needsCompany: true,
  },
};

export const gotoEntries: GotoEntry[] = [
  { label: 'Create Master', group: 'Masters', screen: 'masters.create', keywords: 'new ledger group item' },
  { label: 'Alter Master', group: 'Masters', screen: 'masters.alter', keywords: 'edit modify' },
  { label: 'Chart of Accounts', group: 'Masters', screen: 'masters.chart', keywords: 'list' },
];
