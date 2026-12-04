'use client';

/**
 * Supabase implementation of TallyRemote (browser, signed-in user's session; RLS applies).
 * Reads: `tally_records` filtered by seq. Writes: the `tally_push` RPC only.
 */
import { createClient } from '@/lib/supabase/client';
import type { Json } from '@/types/database';
import type { RemoteRow } from '../types';
import type { PushResult, PushRow, TallyRemote } from './sync';

export function supabaseRemote(): TallyRemote {
  const supabase = createClient();
  return {
    async pull(since, limit) {
      const { data, error } = await supabase
        .from('tally_records')
        .select('id, company_id, kind, data, deleted, seq, updated_at')
        .gt('seq', since)
        .order('seq', { ascending: true })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => ({ ...row, seq: Number(row.seq) }) as unknown as RemoteRow);
    },
    async push(rows: PushRow[]) {
      const { data, error } = await supabase.rpc('tally_push', { p_rows: rows as unknown as Json });
      if (error) throw new Error(error.message);
      const result = (data ?? { applied: [], conflicts: [] }) as unknown as PushResult;
      return {
        applied: result.applied.map((a) => ({ id: a.id, seq: Number(a.seq) })),
        conflicts: result.conflicts.map((c) => ({ ...c, seq: Number(c.seq) })),
        rejected: result.rejected ?? [],
      };
    },
  };
}
