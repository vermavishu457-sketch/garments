/**
 * All screens, merged from the per-area registries. Each area owns its folder and
 * its index.ts, so areas can be built independently.
 */
import type { GotoEntry, ScreenRegistry } from '../core/screens';
import * as advAccounts from './adv-accounts';
import * as advGst from './adv-gst';
import * as advInventory from './adv-inventory';
import * as company from './company';
import * as companyTools from './company-tools';
import * as editLog from './edit-log';
import * as exportTools from './export-tools';
import * as forex from './forex';
import * as gstFiling from './gst-filing';
import * as jobWork from './job-work';
import * as security from './security';
import * as tds from './tds';
import * as tools from './tools';
import * as gateway from './gateway';
import * as inventoryMasters from './inventory-masters';
import * as masters from './masters';
import * as payroll from './payroll';
import * as reportsBooks from './reports-books';
import * as reportsFinancial from './reports-financial';
import * as reportsInventory from './reports-inventory';
import * as utilities from './utilities';
import * as vouchers from './vouchers';

const AREAS = [
  gateway,
  company,
  masters,
  inventoryMasters,
  vouchers,
  reportsFinancial,
  reportsBooks,
  reportsInventory,
  utilities,
  advGst,
  advAccounts,
  advInventory,
  payroll,
  exportTools,
  gstFiling,
  tds,
  editLog,
  security,
  forex,
  tools,
  companyTools,
  jobWork,
];

export const SCREENS: ScreenRegistry = Object.assign({}, ...AREAS.map((a) => a.screens));

export const GOTO_ENTRIES: GotoEntry[] = AREAS.flatMap((a) => a.gotoEntries);
