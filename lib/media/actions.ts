'use server';

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { can, type Permission } from '@/lib/auth/permissions';
import type { SessionUser } from '@/lib/auth/session';
import { validateUpload } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { ingestMedia, listMedia, toMediaItem } from './store';
import { MEDIA_ACCEPT, MEDIA_MAX_BYTES, cleanFolder, type MediaItem, type MediaPage } from './types';

/**
 * The media library is shared by several admin areas (product photos, page builder,
 * client logos, brand logo), so browsing / uploading / editing alt text is open to any
 * staff member who holds one of them. Deleting a file is limited to `content`.
 */
const MEDIA_AREAS: Permission[] = ['content', 'products', 'marketing', 'settings'];

function mediaAction<T>(
  handler: (user: SessionUser) => Promise<ActionResult<T>>,
  areas: Permission[] = MEDIA_AREAS,
): Promise<ActionResult<T>> {
  return staffAction('dashboard', async (user) => {
    if (!areas.some((area) => can(user.profile, area))) {
      return fail('You do not have permission to use the media library.');
    }
    return handler(user);
  });
}

/* ---- upload ---------------------------------------------------------------------- */

/** Small files (≤ ~4 MB): one call. FormData: `file`, optional `folder`, `alt`. */
export async function uploadMediaAction(formData: FormData): Promise<ActionResult<MediaItem>> {
  return mediaAction(async (user) => {
    const file = formData.get('file');
    if (!(file instanceof File)) return fail('No file was uploaded.');
    const checked = await validateUpload(file, 'media');
    if (!checked.ok) return fail(checked.error);
    try {
      const item = await ingestMedia(checked.file, {
        folder: String(formData.get('folder') ?? ''),
        alt: String(formData.get('alt') ?? ''),
        userId: user.id,
      });
      await audit(user, 'media.upload', {
        entityType: 'media',
        entityId: item.id,
        summary: `Uploaded ${checked.file.originalName} to ${item.folder}`,
      });
      return ok(item, 'Uploaded');
    } catch (error) {
      console.error('[media] upload failed', error);
      return fail('This file could not be processed. Try exporting it again as JPG or PNG.');
    }
  });
}

const directUploadSchema = z.object({
  size: z.number().int().positive().max(MEDIA_MAX_BYTES, 'File is too large (max 50 MB).'),
  type: z.string().refine((t) => MEDIA_ACCEPT.split(',').includes(t), 'This file type is not allowed.'),
});

/**
 * Large files, step 1: a one-time signed URL so the browser can send the file straight
 * to Storage (staging path `_incoming/<uuid>`). Nothing is listed in the library until
 * step 2 has validated the real bytes.
 */
export async function createMediaUploadUrlAction(input: {
  size: number;
  type: string;
}): Promise<ActionResult<{ path: string; signedUrl: string }>> {
  return mediaAction(async () => {
    const parsed = directUploadSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'This file cannot be uploaded.');
    const path = `_incoming/${randomUUID()}`;
    const { data, error } = await createAdminClient().storage.from('media').createSignedUploadUrl(path);
    if (error || !data) return fail('Could not start the upload. Please try again.');
    return ok({ path, signedUrl: data.signedUrl });
  });
}

const finalizeSchema = z.object({
  path: z.string().regex(/^_incoming\/[0-9a-f-]{36}$/),
  name: z.string().max(200).default('upload'),
  folder: z.string().max(60).default(''),
  alt: z.string().max(300).default(''),
});

/** Large files, step 2: validate the staged object (size + magic bytes), process, publish, clean up. */
export async function finalizeMediaUploadAction(input: {
  path: string;
  name: string;
  folder?: string;
  alt?: string;
}): Promise<ActionResult<MediaItem>> {
  return mediaAction(async (user) => {
    const parsed = finalizeSchema.safeParse(input);
    if (!parsed.success) return fail('Invalid upload.');
    const { path, name, folder, alt } = parsed.data;
    const storage = createAdminClient().storage.from('media');
    try {
      const { data: blob, error } = await storage.download(path);
      if (error || !blob) return fail('The uploaded file was not found. Please try again.');
      const checked = await validateUpload(new File([blob], name), 'media');
      if (!checked.ok) return fail(checked.error);
      const item = await ingestMedia(checked.file, { folder, alt, userId: user.id });
      await audit(user, 'media.upload', {
        entityType: 'media',
        entityId: item.id,
        summary: `Uploaded ${checked.file.originalName} to ${item.folder}`,
      });
      return ok(item, 'Uploaded');
    } catch (error) {
      console.error('[media] finalize failed', error);
      return fail('This file could not be processed.');
    } finally {
      await storage.remove([path]); // the staging copy is never kept
    }
  });
}

/* ---- browse ---------------------------------------------------------------------- */

const listSchema = z.object({
  q: z.string().max(100).optional(),
  kind: z.enum(['image', 'video', 'document', '']).optional(),
  folder: z.string().max(60).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
  pageSize: z.number().int().min(6).max(96).optional(),
});

export async function listMediaAction(input: z.input<typeof listSchema>): Promise<ActionResult<MediaPage>> {
  return mediaAction(async () => {
    const parsed = listSchema.safeParse(input);
    if (!parsed.success) return fail('Invalid filters.');
    return ok(await listMedia(parsed.data));
  });
}

/* ---- edit / delete ----------------------------------------------------------------- */

const updateSchema = z.object({
  id: z.string().uuid(),
  alt: z.string().trim().max(300).optional(),
  folder: z.string().max(60).optional(),
  focalX: z.number().min(0).max(1).optional(),
  focalY: z.number().min(0).max(1).optional(),
});

export async function updateMediaAction(
  input: z.input<typeof updateSchema>,
): Promise<ActionResult<MediaItem>> {
  return mediaAction(async (user) => {
    const parsed = updateSchema.safeParse(input);
    if (!parsed.success) return fail('Please check the values.');
    const { id, alt, folder, focalX, focalY } = parsed.data;
    const { data, error } = await createAdminClient()
      .from('media')
      .update({
        ...(alt !== undefined ? { alt } : {}),
        ...(folder !== undefined ? { folder: cleanFolder(folder) } : {}),
        ...(focalX !== undefined ? { focal_x: Math.round(focalX * 1000) / 1000 } : {}),
        ...(focalY !== undefined ? { focal_y: Math.round(focalY * 1000) / 1000 } : {}),
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error || !data) return fail('Could not update this file.');
    await audit(user, 'media.update', {
      entityType: 'media',
      entityId: id,
      summary: 'Updated media details',
    });
    return ok(toMediaItem(data), 'Saved');
  });
}

/** Removes the Storage object AND the library row. Pages that still use the URL will show a broken image. */
export async function deleteMediaAction(id: string): Promise<ActionResult> {
  return mediaAction(
    async (user) => {
      if (!z.string().uuid().safeParse(id).success) return fail('Invalid file.');
      const supabase = createAdminClient();
      const { data: row } = await supabase
        .from('media')
        .select('id, bucket, path, url')
        .eq('id', id)
        .maybeSingle();
      if (!row) return fail('This file no longer exists.');
      const { error: storageError } = await supabase.storage.from('media').remove([row.path]);
      if (storageError) return fail('Could not delete the file from storage.');
      const { error } = await supabase.from('media').delete().eq('id', id);
      if (error) return fail('The file was removed but its library record could not be deleted.');
      await audit(user, 'media.delete', { entityType: 'media', entityId: id, summary: `Deleted ${row.url}` });
      return ok(undefined, 'File deleted');
    },
    ['content'],
  );
}
