import { BlogForm } from '@/components/admin/content/BlogForm';
import { PageHeader } from '@/components/admin/ui';
import { requirePermission } from '@/lib/auth/session';
import { EMPTY_POST, blogFormContext } from '../_post';

export const metadata = { title: 'New post' };

export default async function NewBlogPostPage() {
  await requirePermission('content');
  return (
    <>
      <PageHeader title="New post" back={{ href: '/admin/blog', label: 'Blog' }} />
      <BlogForm post={EMPTY_POST} {...await blogFormContext()} />
    </>
  );
}
