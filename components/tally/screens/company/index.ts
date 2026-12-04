import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { CompanyAlter, CompanyCreate, CompanySelect } from './CompanyScreens';

// Company Features (F11, screen id 'features') lives in the utilities area; Company
// Creation opens it with params { created: true } after saving a new company.
export const screens: ScreenRegistry = {
  'company.create': { title: 'Company Creation', component: CompanyCreate },
  'company.alter': { title: 'Company Alteration', component: CompanyAlter, needsCompany: true },
  'company.select': { title: 'Select Company', component: CompanySelect },
};

export const gotoEntries: GotoEntry[] = [
  { label: 'Create Company', group: 'Company', screen: 'company.create', keywords: 'new company' },
  { label: 'Alter Company', group: 'Company', screen: 'company.alter', keywords: 'edit company gstin pan' },
  { label: 'Select Company', group: 'Company', screen: 'company.select', keywords: 'open company f3 sample' },
];
