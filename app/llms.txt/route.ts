import { buildLlmsTxt, markdownResponse } from '@/lib/seo/llms';

/** /llms.txt – concise, factual company + catalog summary for AI assistants (generated from live data). */
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  return markdownResponse(await buildLlmsTxt('concise'));
}
