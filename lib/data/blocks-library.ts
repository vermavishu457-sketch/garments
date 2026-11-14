import 'server-only';

import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { CACHE_TAGS } from '@/lib/cache';
import { blockInstanceSchema, type BlockInstance } from '@/lib/pagebuilder/types';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/* =============================================================================
   Saved reusable sections (`blocks_library`).
   The table is staff-only under RLS, so the cookie-less anon client used for other
   public reads cannot see it. These reads therefore use the service role — safe
   here because (a) the id comes from a published page, (b) only the block JSON is
   returned, and (c) the result is cached and re-validated with Zod before use.
   Tag: CACHE_TAGS.pages (the page builder invalidates it on publish / library edits).
   ============================================================================= */

export type SavedBlock = { id: string; name: string; block: BlockInstance };
export type SavedBlockSummary = {
  id: string;
  name: string;
  type: string;
  thumbnail: string | null;
  updatedAt: string;
};

const loadSavedBlock = unstable_cache(
  async (id: string): Promise<{ id: string; name: string; block: unknown } | null> => {
    if (!isAdminClientConfigured()) return null;
    const { data, error } = await createAdminClient()
      .from('blocks_library')
      .select('id, name, block')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      console.error('[blocks-library] load failed:', error.message);
      return null;
    }
    return data;
  },
  ['blocks-library-item'],
  { tags: [CACHE_TAGS.pages], revalidate: 3600 },
);

/** One saved section, or null when it does not exist, is malformed, or Supabase is not connected. */
export async function getSavedBlock(id: string): Promise<SavedBlock | null> {
  if (!z.string().uuid().safeParse(id).success) return null;
  const row = await loadSavedBlock(id);
  if (!row) return null;
  const parsed = blockInstanceSchema.safeParse(row.block);
  return parsed.success ? { id: row.id, name: row.name, block: parsed.data } : null;
}

const loadSavedBlocks = unstable_cache(
  async (): Promise<SavedBlockSummary[]> => {
    if (!isAdminClientConfigured()) return [];
    const { data, error } = await createAdminClient()
      .from('blocks_library')
      .select('id, name, block, thumbnail, updated_at')
      .order('name')
      .limit(500);
    if (error || !data) return [];
    return data.map((row) => {
      const type = (row.block as { type?: unknown } | null)?.type;
      return {
        id: row.id,
        name: row.name,
        type: typeof type === 'string' ? type : 'unknown',
        thumbnail: row.thumbnail,
        updatedAt: row.updated_at,
      };
    });
  },
  ['blocks-library-list'],
  { tags: [CACHE_TAGS.pages], revalidate: 3600 },
);

/** Names of all saved sections (for pickers). Call only from staff-authorised code. */
export async function listSavedBlocks(): Promise<SavedBlockSummary[]> {
  return loadSavedBlocks();
}
