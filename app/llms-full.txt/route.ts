import { buildLlmsTxt, markdownResponse } from '@/lib/seo/llms';

/** /llms-full.txt – the complete version: every product with specs, MOQ and public prices, FAQs, all pages. */
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  return markdownResponse(await buildLlmsTxt('full'));
}
