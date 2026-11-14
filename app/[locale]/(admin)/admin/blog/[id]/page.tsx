import { notFound } from 'next/navigation';
import { BlogForm } from '@/components/admin/content/BlogForm';
import { PageHeader } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate } from '@/lib/utils';
import { blogFormContext, toFormPost } from '../_post';

export const metadata = { title: 'Edit post' };

export default async function EditBlogPostPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('content');
  const { id } = await params;
  if (!isAdminClientConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: row } = await createAdminClient().from('blog_posts').select('*').eq('id', id).maybeSingle();
  if (!row) notFound();

  return (
    <>
      <PageHeader
        title={row.title}
        description={`Last saved ${formatDate(row.updated_at, 'en', 'datetime')}`}
        back={{ href: '/admin/blog', label: 'Blog' }}
        actions={
          row.is_demo ? <Badge variant="warning">Demo content: replace or delete before launch</Badge> : null
        }
      />
      {/* key: remount with fresh values after a save changes the row */}
      <BlogForm key={row.updated_at} post={toFormPost(row)} {...await blogFormContext()} />
    </>
  );
}
