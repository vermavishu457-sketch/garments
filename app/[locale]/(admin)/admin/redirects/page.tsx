import { RedirectsManager } from '@/components/admin/content/RedirectsManager';
import { FilterBar, PageHeader, Pagination } from '@/components/admin/ui';
import { NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { ilikeTerm, listParams, param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Redirects' };

export default async function RedirectsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('content');
  const sp = await searchParams;
  const { page, pageSize, q, from, to } = listParams(sp, 50);
  const state = param(sp, 'state');
  const configured = isAdminClientConfigured();

  let rows: Tables<'redirects'>[] = [];
  let total = 0;
  if (configured) {
    let query = createAdminClient()
      .from('redirects')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (q) query = query.or(`from_path.ilike.${ilikeTerm(q)},to_path.ilike.${ilikeTerm(q)}`);
    if (state === 'active') query = query.eq('is_active', true);
    if (state === 'inactive') query = query.eq('is_active', false);
    const { data, count } = await query;
    rows = data ?? [];
    total = count ?? 0;
  }

  return (
    <>
      <PageHeader
        title="Redirects"
        description="Send visitors and search engines from an old address to a new one (301 permanent / 302 temporary). One rule covers both the English and the Hindi version of a path."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to manage redirects.
        </Alert>
      ) : (
        <Alert tone="info" className="mb-4">
          New and changed redirects can take <strong>up to a minute</strong> to work: the site re-reads the
          list every 60 seconds. Loops (A → B → A) and duplicate “from” paths are rejected.
        </Alert>
      )}
      <FilterBar q={q} placeholder="Search a path…">
        <NativeSelect name="state" defaultValue={state ?? ''} aria-label="State" className="h-10 w-auto">
          <option value="">Active and inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </NativeSelect>
      </FilterBar>
      <RedirectsManager redirects={rows} />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/redirects"
      />
    </>
  );
}
