/**
 * Area "forex" (completion wave): TallyPrime multi-currency.
 *
 *   forex.rates              { date? }  Rates of Exchange (Standard / Selling / Buying by date)
 *   report.forex-gain-loss   { date? }  Unadjusted Forex Gain/Loss → Alt+J Adjust Forex (journal)
 *
 * Voucher entry hooks (forex amounts, forex bill-wise, realised gain line, Rate of Exchange of a
 * forex invoice): ./entry.tsx, used by vouchers/accounting/Editor.tsx. Engine: lib/tally/engine/forex.ts.
 * Merged by screens/registry.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { ForexGainLoss, RatesOfExchange } from './Screens';

export const screens: ScreenRegistry = {
  'forex.rates': { title: 'Rates of Exchange', component: RatesOfExchange, needsCompany: true },
  'report.forex-gain-loss': {
    title: 'Unadjusted Forex Gain/Loss',
    component: ForexGainLoss,
    needsCompany: true,
  },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Rates of Exchange',
    group: 'Masters',
    screen: 'forex.rates',
    keywords: 'forex currency exchange rate standard selling buying',
  },
  {
    label: 'Forex Gain/Loss',
    group: 'Exception Reports',
    screen: 'report.forex-gain-loss',
    keywords: 'unadjusted forex gain loss revaluation exchange currency',
  },
];
