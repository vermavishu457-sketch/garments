import 'server-only';

import { unstable_cache } from 'next/cache';
import { createPublicClient } from '@/lib/supabase/public';
import { CACHE_TAGS } from '@/lib/cache';
import type { Locale } from './routing';

/**
 * UI strings.
 *   defaults  → messages/<locale>/<namespace>.json   (in git, one file per namespace)
 *   overrides → `translations` table (Admin → Content → Translations), key = "namespace.path.to.key"
 * Hindi falls back to English per key, so a missing translation never breaks a page.
 */
export const MESSAGE_NAMESPACES = [
  'common',
  'nav',
  'forms',
  'catalog',
  'cart',
  'checkout',
  'auth',
  'account',
  'b2b',
  'howto',
  'tracking',
] as const;

export type MessageNamespace = (typeof MESSAGE_NAMESPACES)[number];
type MessageTree = { [key: string]: string | MessageTree };

async function loadFile(locale: Locale, namespace: MessageNamespace): Promise<MessageTree> {
  try {
    const mod = (await import(`../../messages/${locale}/${namespace}.json`)) as { default: MessageTree };
    return mod.default;
  } catch {
    return {};
  }
}

function deepMerge(base: MessageTree, override: MessageTree): MessageTree {
  const result: MessageTree = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    if (typeof value === 'object' && typeof current === 'object') {
      result[key] = deepMerge(current, value);
    } else if (value !== '' && value !== null && value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function setPath(tree: MessageTree, path: string, value: string): void {
  const parts = path.split('.');
  let node = tree;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!;
    const next = node[part];
    if (typeof next !== 'object') {
      node[part] = {};
    }
    node = node[part] as MessageTree;
  }
  node[parts[parts.length - 1]!] = value;
}

const getOverrides = unstable_cache(
  async (): Promise<Array<{ key: string; en: string | null; hi: string | null }>> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data, error } = await supabase.from('translations').select('key, en, hi');
    if (error) return [];
    return data;
  },
  ['translation-overrides'],
  { tags: [CACHE_TAGS.translations], revalidate: 3600 },
);

export async function loadMessages(locale: Locale): Promise<MessageTree> {
  const messages: MessageTree = {};
  await Promise.all(
    MESSAGE_NAMESPACES.map(async (namespace) => {
      const en = await loadFile('en', namespace);
      messages[namespace] = locale === 'en' ? en : deepMerge(en, await loadFile(locale, namespace));
    }),
  );
  for (const row of await getOverrides()) {
    const value = locale === 'hi' ? (row.hi ?? row.en) : row.en;
    if (value) setPath(messages, row.key, value);
  }
  return messages;
}

/** Subset of namespaces to send to Client Components (keeps the RSC payload small). */
export function pickMessages(messages: Record<string, unknown>, namespaces: readonly MessageNamespace[]) {
  const result: Record<string, unknown> = {};
  for (const namespace of namespaces) {
    if (namespace in messages) result[namespace] = messages[namespace];
  }
  return result;
}
