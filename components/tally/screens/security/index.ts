/**
 * Area "security" (completion wave): Security Control and TallyVault. Merged by screens/registry.ts.
 *
 *   security.users   Users and Passwords (Alt+K)
 *   security.roles   User Roles — Name of User Role / List of User Roles (Alt+K)
 *   security.role    User Role Creation / Alteration {id?}
 *   security.vault   TallyVault: set, change or remove the password (Alt+K)
 *
 * Importing this module installs the company gate (password before a secured / encrypted company
 * opens) and the store's write guard; SecurityRuntime (mounted by the Shell) adds the screen gate,
 * Access Denied messages, print/export checks, Shut log-out and idle auto log-out.
 */
import { installWriteGuard } from '@/lib/tally/security/guard';
import { tallyStore } from '@/lib/tally/store/store';
import { setCompanyGate } from '../../core/app';
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { UserRoleForm, UserRolePick } from './Roles';
import { securityGate } from './runtime';
import { UsersAndPasswords } from './Users';
import { TallyVaultScreen } from './Vault';

setCompanyGate(securityGate);
installWriteGuard(tallyStore);

export const screens: ScreenRegistry = {
  'security.users': { title: 'Users and Passwords', component: UsersAndPasswords, needsCompany: true },
  'security.roles': { title: 'User Roles', component: UserRolePick, needsCompany: true },
  'security.role': {
    title: (p: { id?: string }) => (p.id ? 'User Role Alteration' : 'User Role Creation'),
    component: UserRoleForm,
    needsCompany: true,
  },
  'security.vault': { title: 'TallyVault', component: TallyVaultScreen, needsCompany: true },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Users and Passwords',
    group: 'Security',
    screen: 'security.users',
    keywords: 'security control login password user',
  },
  {
    label: 'User Roles',
    group: 'Security',
    screen: 'security.roles',
    keywords: 'security levels owner data entry access rights',
  },
  {
    label: 'TallyVault',
    group: 'Security',
    screen: 'security.vault',
    keywords: 'encrypt encryption vault password',
  },
];

export { SecurityRuntime, changeUser, securityMenuItems } from './runtime';
export {
  CompanySecurityFields,
  applySecurityDraft,
  initialSecurityDraft,
  securityDraftError,
  type SecurityDraft,
} from './CompanySecurity';
export { allowed, canRemove, canWrite, useAllowed } from './ui';
