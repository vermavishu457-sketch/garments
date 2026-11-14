import Link from 'next/link';
import { FaqManager, type FaqRow } from '@/components/admin/content/FaqManager';
import { PageHeader, Panel } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/misc';
import { FAQ_SCOPE_VALUES } from '@/lib/admin/content/faq-scopes';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const metadata = { title: 'FAQs' };

export default async function FaqsPage() {
  await requirePermission('content');
  const configured = isAdminClientConfigured();

  let all: Tables<'faqs'>[] = [];
  const refNames = new Map<string, string>();
  if (configured) {
    const supabase = createAdminClient();
    const { data } = await supabase.from('faqs').select('*').order('sort_order').limit(2000);
    all = data ?? [];
    const productIds = all.filter((f) => f.scope === 'product' && f.ref_id).map((f) => f.ref_id as string);
    const categoryIds = all.filter((f) => f.scope === 'category' && f.ref_id).map((f) => f.ref_id as string);
    const [products, categories] = await Promise.all([
      productIds.length > 0
        ? supabase
            .from('products')
            .select('id, name_en')
            .in('id', [...new Set(productIds)])
        : Promise.resolve({ data: [] }),
      categoryIds.length > 0
        ? supabase
            .from('categories')
            .select('id, name_en')
            .in('id', [...new Set(categoryIds)])
        : Promise.resolve({ data: [] }),
    ]);
    for (const row of [...(products.data ?? []), ...(categories.data ?? [])])
      refNames.set(row.id, row.name_en);
  }

  const editableScopes: readonly string[] = FAQ_SCOPE_VALUES;
  const editable: FaqRow[] = all.filter((f) => f.ref_id === null && editableScopes.includes(f.scope));
  // product / category FAQs (and any other scoped ones) are managed where they belong
  const scoped = all.filter((f) => f.ref_id !== null || !editableScopes.includes(f.scope));

  return (
    <>
      <PageHeader
        title="FAQs"
        description="Reusable questions and answers in English and Hindi. FAQ sections on pages pick a group; answers are also published as FAQ structured data for search engines."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to manage FAQs. The public site is showing built-in sample questions.
        </Alert>
      ) : null}
      <FaqManager faqs={editable} />

      {scoped.length > 0 ? (
        <Panel
          className="mt-8"
          title="Product & category questions"
          description="Read-only here. Edit them on the product or category they belong to."
          padded={false}
        >
          <ul className="divide-y divide-border">
            {scoped.map((faq) => {
              const name = faq.ref_id ? refNames.get(faq.ref_id) : null;
              const href =
                faq.scope === 'product' && faq.ref_id
                  ? `/admin/products/${faq.ref_id}`
                  : faq.scope === 'category'
                    ? '/admin/categories'
                    : null;
              return (
                <li
                  key={faq.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{faq.question_en}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="capitalize">{faq.scope}</span>
                      {name ? `: ${name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {faq.is_active ? (
                      <Badge variant="success">Live</Badge>
                    ) : (
                      <Badge variant="neutral">Hidden</Badge>
                    )}
                    {href ? (
                      <Link
                        href={href}
                        className="font-medium text-brand-strong underline-offset-4 hover:underline"
                      >
                        Open {faq.scope}
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
