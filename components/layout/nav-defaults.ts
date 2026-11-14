import type { NavItem } from '@/lib/data/content';

type T = (key: string) => string;

/** Built-in menus, used until the admin customises them in Admin → Content → Navigation. */
export function defaultHeaderNav(t: T): NavItem[] {
  const item = (id: string, label: string, href: string, description: string | null = null): NavItem => ({
    id,
    label,
    href,
    description,
    image: null,
    children: [],
  });
  return [
    item('products', t('products'), '/products'),
    {
      ...item('business', t('bulkOrder'), '/bulk-order'),
      children: [
        item('bulk', t('bulkOrder'), '/bulk-order', t('desc.bulkOrder')),
        item('private-label', t('privateLabel'), '/private-label', t('desc.privateLabel')),
        item('uniforms', t('uniforms'), '/uniforms', t('desc.uniforms')),
        item('dealership', t('dealership'), '/dealership', t('desc.dealership')),
        item('catalog', t('catalog'), '/catalog', t('desc.catalog')),
      ],
    },
    item('factory', t('factory'), '/factory'),
    item('how', t('howToOrder'), '/how-to-order'),
    item('about', t('about'), '/about'),
    item('contact', t('contact'), '/contact'),
  ];
}

export function defaultFooterNav(t: T): { company: NavItem[]; buyers: NavItem[]; legal: NavItem[] } {
  const item = (id: string, label: string, href: string): NavItem => ({
    id,
    label,
    href,
    description: null,
    image: null,
    children: [],
  });
  return {
    company: [
      item('about', t('about'), '/about'),
      item('factory', t('factory'), '/factory'),
      item('private-label', t('privateLabel'), '/private-label'),
      item('uniforms', t('uniforms'), '/uniforms'),
      item('dealership', t('dealership'), '/dealership'),
      item('blog', t('blog'), '/blog'),
      item('contact', t('contact'), '/contact'),
    ],
    buyers: [
      item('bulk', t('bulkOrder'), '/bulk-order'),
      item('how', t('howToOrder'), '/how-to-order'),
      item('track', t('track'), '/track'),
      item('shipping', t('shipping'), '/shipping'),
      item('returns', t('returns'), '/returns'),
      item('size', t('sizeGuide'), '/size-guide'),
      item('fabric', t('fabricGuide'), '/fabric-guide'),
      item('catalog', t('catalog'), '/catalog'),
    ],
    legal: [item('terms', t('terms'), '/terms'), item('privacy', t('privacy'), '/privacy')],
  };
}
