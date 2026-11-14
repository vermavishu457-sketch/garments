import 'server-only';

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { Locale } from '@/lib/i18n/routing';

/**
 * Programmatic SEO landing pages generated from the catalog (never thin duplicates):
 *   /manufacturer/<product-type>-manufacturer-in-<city>
 *   /bulk-<product>-manufacturers
 *   /private-label-<product>
 * The CMS catch-all route calls `resolveProgrammaticPage` when no CMS page matches.
 */
export type ProgrammaticPage = { metadata: Metadata; node: ReactNode };

export async function resolveProgrammaticPage(
  _slug: string[],
  _locale: Locale,
): Promise<ProgrammaticPage | null> {
  return null;
}

/** Locale-less paths of every programmatic page, for the sitemap and static generation. */
export async function listProgrammaticPaths(): Promise<Array<{ path: string; updatedAt: string | null }>> {
  return [];
}
