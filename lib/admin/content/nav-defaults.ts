import 'server-only';

import { defaultFooterNav, defaultHeaderNav } from '@/components/layout/nav-defaults';
import type { NavItem } from '@/lib/data/content';
import { loadMessages } from '@/lib/i18n/messages';

export const NAV_MENUS = ['header', 'footer', 'mobile', 'legal'] as const;
export type NavMenu = (typeof NAV_MENUS)[number];

type Tree = { [key: string]: string | Tree };
export type SeedItem = {
  label_en: string;
  label_hi: string | null;
  href: string;
  description_en: string | null;
  description_hi: string | null;
  children: SeedItem[];
};

function translator(tree: unknown): (key: string) => string {
  return (key) => {
    let node: unknown = tree;
    for (const part of key.split('.')) {
      node = typeof node === 'object' && node !== null ? (node as Tree)[part] : undefined;
    }
    return typeof node === 'string' ? node : key;
  };
}

/** Pair the English and Hindi versions of a built-in menu (same structure, same order). */
function zip(en: NavItem[], hi: NavItem[]): SeedItem[] {
  return en.map((item, index) => {
    const other = hi[index];
    return {
      label_en: item.label,
      label_hi: other && other.label !== item.label ? other.label : null,
      href: item.href,
      description_en: item.description,
      description_hi: other?.description && other.description !== item.description ? other.description : null,
      children: zip(item.children, other?.children ?? []),
    };
  });
}

/** The built-in version of a menu, in both languages, as it would be copied into the table. */
export async function builtInMenu(menu: NavMenu): Promise<SeedItem[]> {
  // loadMessages = messages/<locale>/*.json + any overrides from Admin → Translations
  const [en, hi] = await Promise.all([loadMessages('en'), loadMessages('hi')]);
  const navEn = translator(en.nav);
  const navHi = translator(hi.nav);
  if (menu === 'header' || menu === 'mobile') return zip(defaultHeaderNav(navEn), defaultHeaderNav(navHi));

  const footerEn = defaultFooterNav(navEn);
  const footerHi = defaultFooterNav(navHi);
  if (menu === 'legal') return zip(footerEn.legal, footerHi.legal);

  // Footer: each top-level item is a column heading, its children are the links.
  const commonEn = translator(en.common);
  const commonHi = translator(hi.common);
  const group = (key: 'company' | 'buyers'): SeedItem => ({
    label_en: commonEn(`footer.${key}`),
    label_hi: commonHi(`footer.${key}`),
    href: '#',
    description_en: null,
    description_hi: null,
    children: zip(footerEn[key], footerHi[key]),
  });
  return [group('company'), group('buyers')];
}
