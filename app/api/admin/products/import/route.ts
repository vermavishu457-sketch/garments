import { IMPORT_MAX_BYTES, runProductImport } from '@/lib/admin/catalog/import';
import { guardAdminRoute } from '@/lib/admin/catalog/route-guard';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const noStore = { 'Cache-Control': 'private, no-store' };

/**
 * POST /api/admin/products/import?mode=dry|apply   (body: the CSV text)
 * A route handler instead of a server action because CSV files can exceed the
 * 1 MB server-action body limit. Same protection as an action: verified session,
 * `products` permission, same-origin check, row-level validation, audit, invalidate.
 * `dry` only validates and reports; `apply` re-validates and writes the clean products.
 */
export async function POST(request: Request) {
  const guard = await guardAdminRoute(request, 'products');
  if ('response' in guard) return guard.response;

  const mode = new URL(request.url).searchParams.get('mode') === 'apply' ? 'apply' : 'dry';
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > IMPORT_MAX_BYTES)
    return Response.json(
      { error: 'The file is larger than 4 MB. Split it into smaller files.' },
      { status: 413, headers: noStore },
    );
  const csv = await request.text();
  if (csv.length > IMPORT_MAX_BYTES)
    return Response.json(
      { error: 'The file is larger than 4 MB. Split it into smaller files.' },
      { status: 413, headers: noStore },
    );
  if (!csv.trim()) return Response.json({ error: 'The file is empty.' }, { status: 400, headers: noStore });

  try {
    const { slugs, ...report } = await runProductImport(createAdminClient(), csv, mode);
    if (mode === 'apply' && slugs.length) {
      await audit(guard.user, 'product.import', {
        entityType: 'product',
        summary: `CSV import: ${report.products.create} created, ${report.products.update} updated, ${report.variants.create + report.variants.update} variants, ${report.products.skipped} skipped`,
        diff: { products: report.products, variants: report.variants, errors: report.errors.length },
      });
      invalidate(
        CACHE_TAGS.products,
        CACHE_TAGS.categories,
        CACHE_TAGS.collections,
        ...slugs.slice(0, 200).map((slug) => CACHE_TAGS.product(slug)),
      );
    }
    return Response.json(report, { headers: noStore });
  } catch (error) {
    console.error('[admin/products/import] failed', error);
    return Response.json(
      { error: 'The import could not be processed. Check the file and try again.' },
      { status: 500, headers: noStore },
    );
  }
}
