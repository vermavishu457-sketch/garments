/**
 * Every site path used in e-mails, WhatsApp messages and in-app notifications — in one place, so a
 * route rename is a one-line change. Paths are locale-less; `absoluteUrl(locale, path)` (./links.ts)
 * or the locale-aware <Link> adds `/hi` where needed.
 */
export const customerPaths = {
  /** members see the order in their account; guests use the public tracking page (order number + phone) */
  order: (order: { id: string; user_id: string | null; order_number: string }): string =>
    order.user_id ? `/account/orders/${order.id}` : `/track?order=${encodeURIComponent(order.order_number)}`,
  /** guest-safe quote page (unguessable access token) */
  quote: (accessToken: string): string => `/quote/${accessToken}`,
  product: (slug: string): string => `/products/${slug}`,
  cart: '/cart',
  account: '/account',
  samples: '/account/samples',
  products: '/products',
  bulkOrder: '/bulk-order',
  notifications: '/account/notifications',
} as const;

export const adminPaths = {
  order: (id: string): string => `/admin/orders/${id}`,
  quote: (id: string): string => `/admin/quotes/${id}`,
  enquiry: (id: string): string => `/admin/enquiries/${id}`,
  payments: '/admin/payments',
  returnRequest: (id: string): string => `/admin/returns/${id}`,
  sample: (id: string): string => `/admin/samples/${id}`,
  b2bApprovals: '/admin/customers/b2b',
} as const;
