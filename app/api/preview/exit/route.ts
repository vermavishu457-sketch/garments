import { cookies, draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { PREVIEW_COOKIE } from '@/lib/pagebuilder/drafts';

/** Leave draft preview: turn Draft Mode off, forget the preview token, go to the live page. */
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  (await draftMode()).disable();
  (await cookies()).delete(PREVIEW_COOKIE);
  const to = request.nextUrl.searchParams.get('to') ?? '/';
  // Only same-site paths: never an open redirect.
  redirect(to.startsWith('/') && !to.startsWith('//') && !to.includes('\\') ? to : '/');
}
