import 'server-only';

import { serverEnv } from '@/lib/env';
import { fail, type ActionResult } from '@/lib/utils';

/**
 * "Translate with AI, then review" (page builder + product editor).
 * Returns a DRAFT Hindi translation for the given English fields. Nothing is
 * published automatically: the admin reviews and edits the draft first.
 */
export function isAiTranslateConfigured(): boolean {
  return Boolean(serverEnv().ANTHROPIC_API_KEY);
}

export async function translateToHindi(
  fields: Record<string, string>,
  _context?: string,
): Promise<ActionResult<Record<string, string>>> {
  if (!isAiTranslateConfigured())
    return fail('AI translation is not configured. Add ANTHROPIC_API_KEY to enable it.');
  void fields;
  return fail('AI translation is not available yet.');
}
