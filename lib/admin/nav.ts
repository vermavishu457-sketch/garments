import type { Permission } from '@/lib/auth/permissions';

export type AdminNavItem = {
  href: string;
  label: string;
  icon: string; // key into components/admin/nav-icons.tsx
  permission: Permission;
  /** badge counter key (see lib/admin/counts.ts) */
  badge?: 'enquiries' | 'quotes' | 'orders' | 'payments' | 'b2b' | 'reviews' | 'returns' | 'dispatch';
};

export type AdminNavGroup = { title: string; items: AdminNavItem[] };

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    title: 'Overview',
    items: [{ href: '/admin', label: 'Dashboard', icon: 'dashboard', permission: 'dashboard' }],
  },
  {
    title: 'Sales',
    items: [
      {
        href: '/admin/enquiries',
        label: 'Enquiries',
        icon: 'inbox',
        permission: 'enquiries',
        badge: 'enquiries',
      },
      { href: '/admin/quotes', label: 'Quotes (RFQ)', icon: 'quote', permission: 'quotes', badge: 'quotes' },
      { href: '/admin/samples', label: 'Samples', icon: 'sample', permission: 'quotes' },
      { href: '/admin/orders', label: 'Orders', icon: 'orders', permission: 'orders', badge: 'orders' },
      {
        href: '/admin/payments',
        label: 'Payments to verify',
        icon: 'payments',
        permission: 'orders',
        badge: 'payments',
      },
      { href: '/admin/returns', label: 'Returns', icon: 'returns', permission: 'orders', badge: 'returns' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { href: '/admin/production', label: 'Production board', icon: 'production', permission: 'production' },
      {
        href: '/admin/dispatch',
        label: 'Dispatch',
        icon: 'dispatch',
        permission: 'dispatch',
        badge: 'dispatch',
      },
    ],
  },
  {
    title: 'Catalog',
    items: [
      { href: '/admin/products', label: 'Products', icon: 'products', permission: 'products' },
      { href: '/admin/inventory', label: 'Inventory', icon: 'inventory', permission: 'products' },
      { href: '/admin/categories', label: 'Categories', icon: 'categories', permission: 'products' },
      { href: '/admin/collections', label: 'Collections', icon: 'collections', permission: 'products' },
      { href: '/admin/size-charts', label: 'Size charts', icon: 'ruler', permission: 'products' },
    ],
  },
  {
    title: 'Customers',
    items: [
      { href: '/admin/customers', label: 'Customers', icon: 'customers', permission: 'customers' },
      {
        href: '/admin/customers/b2b',
        label: 'B2B approvals',
        icon: 'b2b',
        permission: 'customers',
        badge: 'b2b',
      },
    ],
  },
  {
    title: 'Marketing',
    items: [
      { href: '/admin/coupons', label: 'Coupons', icon: 'coupons', permission: 'marketing' },
      {
        href: '/admin/reviews',
        label: 'Reviews',
        icon: 'reviews',
        permission: 'marketing',
        badge: 'reviews',
      },
      {
        href: '/admin/testimonials',
        label: 'Testimonials & logos',
        icon: 'testimonials',
        permission: 'marketing',
      },
    ],
  },
  {
    title: 'Content',
    items: [
      { href: '/admin/pages', label: 'Pages', icon: 'pages', permission: 'content' },
      { href: '/admin/blog', label: 'Blog', icon: 'blog', permission: 'content' },
      { href: '/admin/faqs', label: 'FAQs', icon: 'faq', permission: 'content' },
      { href: '/admin/media', label: 'Media library', icon: 'media', permission: 'content' },
      { href: '/admin/navigation', label: 'Navigation', icon: 'navigation', permission: 'content' },
      { href: '/admin/redirects', label: 'Redirects', icon: 'redirects', permission: 'content' },
      { href: '/admin/translations', label: 'Translations', icon: 'translations', permission: 'content' },
    ],
  },
  {
    title: 'Insights',
    items: [{ href: '/admin/reports', label: 'Reports', icon: 'reports', permission: 'reports' }],
  },
  {
    title: 'Settings',
    items: [
      { href: '/admin/settings', label: 'Site settings', icon: 'settings', permission: 'settings' },
      { href: '/admin/settings/shipping', label: 'Shipping rules', icon: 'shipping', permission: 'settings' },
      { href: '/admin/settings/tax', label: 'Tax & invoices', icon: 'tax', permission: 'settings' },
      { href: '/admin/team', label: 'Team & roles', icon: 'team', permission: 'team' },
      { href: '/admin/messages', label: 'Message log', icon: 'messages', permission: 'settings' },
      { href: '/admin/audit', label: 'Audit log', icon: 'audit', permission: 'audit' },
    ],
  },
];
