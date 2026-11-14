import 'server-only';

import { z } from 'zod';
import {
  getCategoryRows,
  getPublishedProductRows,
  productImageSchema,
  type ProductImage,
} from '@/lib/data/catalog';
import { SETTINGS_SCHEMAS, type SettingsKey, type SiteSettings } from '@/lib/data/settings-schema';
import { isSupabaseConfigured } from '@/lib/env';
import type { Tables } from '@/types/database';

/* =============================================================================
   Catalog facts shared by the sitemap, llms.txt, the Merchant feed and the
   programmatic SEO pages. Everything is DERIVED from published rows — nothing
   here invents a number.

   Demo rows (is_demo) are sample data. On a connected site they are left out of
   everything search engines and AI assistants read; only in demo mode (no
   Supabase keys) are they used, and then they are labelled as samples.
   ============================================================================= */

export type ProductRow = Tables<'products'>;
export type CategoryRow = Tables<'categories'>;

/** True when the site runs without Supabase and therefore shows the labelled sample catalog. */
export const DEMO_MODE = !isSupabaseConfigured;

export type Span = { min: number; max: number };

export type CategoryFacts = {
  category: CategoryRow;
  products: ProductRow[];
  fabrics: string[];
  gsm: Span | null;
  sizes: string[];
  colors: string[];
  /** lowest MOQ among styles sold in bulk (falls back to the category default) */
  moq: number | null;
  moqSpan: Span | null;
  leadTime: Span | null;
  customizable: number;
  bulkStyles: number;
  retailStyles: number;
  retailFrom: number | null;
  updatedAt: string;
  isDemo: boolean;
};

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL'];

export function sortSizes(sizes: string[]): string[] {
  return [...new Set(sizes)].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase());
    const ib = SIZE_ORDER.indexOf(b.toUpperCase());
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b, undefined, { numeric: true });
  });
}

function span(values: Array<number | null | undefined>): Span | null {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  return nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : null;
}

export function spanText(value: Span | null, unit = ''): string | null {
  if (!value) return null;
  const suffix = unit ? ` ${unit}` : '';
  return value.min === value.max ? `${value.min}${suffix}` : `${value.min}–${value.max}${suffix}`;
}

export function parseProductImages(value: unknown): ProductImage[] {
  const parsed = z.array(productImageSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function latest(dates: Array<string | null | undefined>): string {
  return (
    dates
      .filter((d): d is string => Boolean(d))
      .sort()
      .at(-1) ?? new Date(0).toISOString()
  );
}

/** Published products + active categories that may be shown to crawlers (see the demo rule above). */
export async function getIndexableCatalog(): Promise<{ products: ProductRow[]; categories: CategoryRow[] }> {
  const [products, categories] = await Promise.all([getPublishedProductRows(), getCategoryRows()]);
  if (DEMO_MODE) return { products, categories };
  const real = products.filter((p) => !p.is_demo);
  const used = new Set(real.map((p) => p.category_id));
  return { products: real, categories: categories.filter((c) => !c.is_demo || used.has(c.id)) };
}

export function buildCategoryFacts(category: CategoryRow, all: ProductRow[]): CategoryFacts {
  const products = all.filter((p) => p.category_id === category.id);
  const bulk = products.filter((p) => p.b2b_enabled);
  const retail = products.filter((p) => p.retail_enabled && p.min_price !== null);
  const moqSpan = span(bulk.map((p) => p.moq));
  return {
    category,
    products,
    fabrics: [...new Set(products.map((p) => p.fabric?.trim()).filter((f): f is string => Boolean(f)))],
    gsm: span(products.map((p) => p.gsm)),
    sizes: sortSizes(products.flatMap((p) => p.sizes)),
    colors: [...new Set(products.flatMap((p) => p.colors))].sort(),
    moq: moqSpan?.min ?? category.default_moq,
    moqSpan,
    leadTime: span(products.map((p) => p.lead_time_days)) ?? span([category.default_lead_time_days]),
    customizable: products.filter((p) => p.customization_available).length,
    bulkStyles: bulk.length,
    retailStyles: retail.length,
    retailFrom: retail.length ? Math.min(...retail.map((p) => Number(p.min_price))) : null,
    updatedAt: latest([category.updated_at, ...products.map((p) => p.updated_at)]),
    isDemo: products.length > 0 ? products.every((p) => p.is_demo) : category.is_demo,
  };
}

/** Facts for every category that has at least one published product, in menu order. */
export async function getCategoryFacts(): Promise<CategoryFacts[]> {
  const { products, categories } = await getIndexableCatalog();
  return categories.map((c) => buildCategoryFacts(c, products)).filter((f) => f.products.length > 0);
}

/** The brand city is a placeholder until the admin saves real brand details. */
export function configuredCity(settings: SiteSettings): string | null {
  const city = settings.brand.city.trim();
  if (settings.isPlaceholder || !city || city.toLowerCase() === 'your city') return null;
  return city;
}

/** "Ludhiana, Punjab" – or null while the brand location is still the placeholder. */
export function configuredLocation(settings: SiteSettings): string | null {
  const city = configuredCity(settings);
  if (!city) return null;
  return [city, settings.brand.state.trim()].filter(Boolean).join(', ');
}

export type PublicContact = {
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  hours: string | null;
};

/**
 * Contact details that are safe to state as facts (NAP identical to the footer).
 * Schema defaults such as "+91 00000 00000" or "sales@example.com" are placeholders
 * and are returned as null, also when only some sections have been saved.
 */
export function publicContact(settings: SiteSettings): PublicContact {
  const c = settings.contact;
  const none: PublicContact = { phone: null, whatsapp: null, email: null, address: null, hours: null };
  if (settings.isPlaceholder) return none;
  const realPhone = (value: string) => (value && !/0{5}\s?0{5}/.test(value) ? value : null);
  const addressReal =
    Boolean(c.address_line1) && !/^plot no\. 00\b/i.test(c.address_line1) && c.pincode !== '000000';
  return {
    phone: realPhone(c.phone),
    whatsapp: realPhone(c.whatsapp),
    email: c.email && !/@example\.com$/i.test(c.email) ? c.email : null,
    address: addressReal
      ? [c.address_line1, c.address_line2, c.city, [c.state, c.pincode].filter(Boolean).join(' ')]
          .filter(Boolean)
          .join(', ')
      : null,
    hours: addressReal || realPhone(c.phone) ? c.hours_en || null : null,
  };
}

/**
 * Has the admin actually set this settings section? Schema defaults (50% advance,
 * 3–7 day delivery, 7-day returns …) are placeholders awaiting confirmation, so
 * figures from a section that still equals its defaults are never published as facts.
 */
export function sectionConfigured(settings: SiteSettings, key: Exclude<SettingsKey, 'stats'>): boolean {
  if (settings.isPlaceholder) return false;
  const defaults: unknown = SETTINGS_SCHEMAS[key].parse({});
  return JSON.stringify(settings[key]) !== JSON.stringify(defaults);
}

/** Human list: ['a','b','c'] → 'a, b and c' (uses ';' when an item itself contains a comma). */
export function joinList(items: string[], max = items.length): string {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  const sep = shown.some((item) => item.includes(',')) ? '; ' : ', ';
  if (rest > 0) return `${shown.join(sep)} and ${rest} more`;
  if (shown.length <= 1) return shown.join('');
  return `${shown.slice(0, -1).join(sep)}${sep === '; ' ? ';' : ''} and ${shown.at(-1)}`;
}
