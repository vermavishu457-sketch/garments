/**
 * Admin areas. Admins can do everything; a staff member can only use the areas
 * listed in profiles.staff_permissions (managed in Admin → Team).
 * Enforced on the server in every admin page (requirePermission) and every
 * server action (assertPermission) — never from the client.
 */
export const PERMISSIONS = [
  'dashboard',
  'enquiries',
  'quotes',
  'orders',
  'production',
  'dispatch',
  'products',
  'customers',
  'content',
  'marketing',
  'reports',
  'accounts',
  'settings',
  'team',
  'audit',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  dashboard: 'Dashboard & KPIs',
  enquiries: 'Enquiries inbox',
  quotes: 'Quotes (RFQ) & samples',
  orders: 'Orders, payments & refunds',
  production: 'Production board',
  dispatch: 'Dispatch & shipping',
  products: 'Products, categories & inventory',
  customers: 'Customers & B2B approvals',
  content: 'Pages, blog, media, navigation, translations',
  marketing: 'Coupons, testimonials, reviews',
  reports: 'Reports & exports',
  accounts: 'Accounts books (Tally)',
  settings: 'Site, shipping & tax settings',
  team: 'Team & roles',
  audit: 'Audit log',
};

export type RoleLike = { role: string; staff_permissions?: string[] | null };

export function can(profile: RoleLike | null | undefined, permission: Permission): boolean {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  if (profile.role !== 'staff') return false;
  // every staff member may open the dashboard shell
  if (permission === 'dashboard') return true;
  return (profile.staff_permissions ?? []).includes(permission);
}

export function isStaffRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'staff';
}
