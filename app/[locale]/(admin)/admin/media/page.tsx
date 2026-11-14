import { MediaLibrary } from '@/components/admin/media/MediaLibrary';
import { PageHeader } from '@/components/admin/ui';
import { Alert } from '@/components/ui/misc';
import { can } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { listMedia } from '@/lib/media/store';
import { MEDIA_FOLDERS, type MediaPage } from '@/lib/media/types';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

export const metadata = { title: 'Media library' };

const EMPTY: MediaPage = { items: [], total: 0, page: 1, pageSize: 36, folders: [...MEDIA_FOLDERS] };

export default async function MediaLibraryPage() {
  const user = await requirePermission('content');
  const configured = isAdminClientConfigured();
  const initial = configured ? await listMedia({ page: 1 }).catch(() => EMPTY) : EMPTY;

  return (
    <>
      <PageHeader
        title="Media library"
        description="Photos, videos and documents used across products, pages and the blog. Photos are auto-rotated, capped at 2400 px and stored as WebP; the site then serves the right AVIF / WebP size for each screen."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to upload and manage files. Nothing can be saved yet.
        </Alert>
      ) : null}
      <MediaLibrary initial={initial} canDelete={can(user.profile, 'content')} />
    </>
  );
}
