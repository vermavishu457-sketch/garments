import { Plus } from 'lucide-react';
import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ilikeTerm, listParams, param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate } from '@/lib/utils';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Blog' };

type Row = Pick<
  Tables<'blog_posts'>,
  'id' | 'title' | 'slug' | 'locale' | 'status' | 'published_at' | 'updated_at' | 'author_name' | 'is_demo'
>;

export default async function BlogListPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('content');
  const sp = await searchParams;
  const { page, pageSize, q, from, to } = listParams(sp);
  const status = param(sp, 'status');
  const locale = param(sp, 'locale');

  let rows: Row[] = [];
  let total = 0;
  if (isAdminClientConfigured()) {
    let query = createAdminClient()
      .from('blog_posts')
      .select('id, title, slug, locale, status, published_at, updated_at, author_name, is_demo', {
        count: 'exact',
      })
      .order('updated_at', { ascending: false })
      .range(from, to);
    if (q) query = query.or(`title.ilike.${ilikeTerm(q)},slug.ilike.${ilikeTerm(q)}`);
    if (status === 'draft' || status === 'published') query = query.eq('status', status);
    if (locale === 'en' || locale === 'hi') query = query.eq('locale', locale);
    const { data, count } = await query;
    rows = data ?? [];
    total = count ?? 0;
  }
  const now = new Date().toISOString();

  return (
    <>
      <PageHeader
        title="Blog"
        description="Guides and news. Posts are written per language; a post with a future publish date is scheduled."
        actions={
          <Button asChild variant="brand" size="sm">
            <Link href="/admin/blog/new">
              <Plus aria-hidden="true" />
              New post
            </Link>
          </Button>
        }
      />
      <FilterBar q={q} placeholder="Search title or slug…">
        <NativeSelect name="status" defaultValue={status ?? ''} aria-label="Status" className="h-10 w-auto">
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
        </NativeSelect>
        <NativeSelect name="locale" defaultValue={locale ?? ''} aria-label="Language" className="h-10 w-auto">
          <option value="">All languages</option>
          <option value="en">English</option>
          <option value="hi">Hindi</option>
        </NativeSelect>
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={q || status || locale ? 'No posts match these filters' : 'No posts yet'}
          description="Write about fabrics, GSM, sizing or how bulk orders work: the questions buyers actually ask."
          action={
            <Button asChild size="sm">
              <Link href="/admin/blog/new">Write the first post</Link>
            </Button>
          }
        />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Language</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Publish date</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const scheduled = row.status === 'published' && !!row.published_at && row.published_at > now;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-md">
                      <Link href={`/admin/blog/${row.id}`} className="font-semibold hover:underline">
                        {row.title}
                      </Link>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        /blog/{row.slug}
                        {row.author_name ? ` · ${row.author_name}` : ''}
                      </p>
                    </TableCell>
                    <TableCell>{row.locale === 'hi' ? 'Hindi' : 'English'}</TableCell>
                    <TableCell>
                      <span className="flex flex-wrap gap-1">
                        {scheduled ? (
                          <Badge variant="info">Scheduled</Badge>
                        ) : row.status === 'published' ? (
                          <Badge variant="success">Published</Badge>
                        ) : (
                          <Badge variant="neutral">Draft</Badge>
                        )}
                        {row.is_demo ? <Badge variant="warning">Demo</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.published_at ? formatDate(row.published_at, 'en', 'datetime') : '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDate(row.updated_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      )}
      <Pagination page={page} pageSize={pageSize} total={total} searchParams={sp} basePath="/admin/blog" />
    </>
  );
}
