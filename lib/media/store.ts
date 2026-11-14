import 'server-only';

import sharp from 'sharp';
import { ilikeTerm } from '@/lib/admin/list';
import { publicUrl, storeFile, type ValidatedFile } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';
import { processImage } from './process';
import {
  MEDIA_FOLDERS,
  cleanFolder,
  type MediaItem,
  type MediaKind,
  type MediaListInput,
  type MediaPage,
} from './types';

/* Media library data access (service role). Callers authorise first — see lib/media/actions.ts. */

export function toMediaItem(row: Tables<'media'>): MediaItem {
  return {
    id: row.id,
    url: row.url,
    path: row.path,
    kind: row.kind === 'video' || row.kind === 'document' ? row.kind : 'image',
    alt: row.alt,
    width: row.width,
    height: row.height,
    blurhash: row.blurhash,
    mime: row.mime,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    focalX: Number(row.focal_x),
    focalY: Number(row.focal_y),
    folder: row.folder ?? 'general',
    createdAt: row.created_at,
  };
}

export async function listMedia(input: MediaListInput = {}): Promise<MediaPage> {
  const supabase = createAdminClient();
  const page = Math.max(1, Math.floor(input.page ?? 1));
  const pageSize = Math.min(96, Math.max(6, Math.floor(input.pageSize ?? 36)));
  const from = (page - 1) * pageSize;

  let query = supabase
    .from('media')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, from + pageSize - 1);
  if (input.kind) query = query.eq('kind', input.kind);
  if (input.folder) query = query.eq('folder', input.folder);
  if (input.q?.trim()) {
    const term = ilikeTerm(input.q);
    query = query.or(`alt.ilike.${term},folder.ilike.${term},mime.ilike.${term}`);
  }

  const [{ data, count, error }, { data: folderRows }] = await Promise.all([
    query,
    supabase.from('media').select('folder').not('folder', 'is', null).limit(5000),
  ]);
  if (error) throw new Error(`Could not load the media library: ${error.message}`);

  const folders = [
    ...new Set([
      ...MEDIA_FOLDERS,
      ...(folderRows ?? []).map((r) => r.folder).filter((f): f is string => !!f),
    ]),
  ].sort();
  return { items: (data ?? []).map(toMediaItem), total: count ?? 0, page, pageSize, folders };
}

const RASTER: ReadonlyArray<ValidatedFile['kind']> = ['jpeg', 'png', 'webp', 'avif'];

/**
 * Store one validated file in the public `media` bucket under
 * `<folder>/<yyyy>/<random>.<ext>` and create its `media` row.
 * Photos are normalised to a WebP master first (see process.ts); SVG, video and PDF
 * are stored as uploaded.
 */
export async function ingestMedia(
  file: ValidatedFile,
  options: { folder?: string | null; alt?: string | null; userId: string },
): Promise<MediaItem> {
  const folder = cleanFolder(options.folder);
  let stored = file;
  let width: number | null = null;
  let height: number | null = null;
  let blurhash: string | null = null;

  if (RASTER.includes(file.kind)) {
    const image = await processImage(file.bytes);
    stored = {
      ...file,
      bytes: image.bytes,
      kind: 'webp',
      mime: 'image/webp',
      ext: 'webp',
      size: image.bytes.byteLength,
    };
    ({ width, height, blurhash } = image);
  } else if (file.kind === 'svg') {
    try {
      const meta = await sharp(file.bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
    } catch {
      // dimensions are optional for vectors
    }
  }

  const kind: MediaKind =
    file.kind === 'pdf' ? 'document' : file.kind === 'mp4' || file.kind === 'webm' ? 'video' : 'image';
  const year = new Date().getFullYear();
  const { path } = await storeFile('media', `${folder}/${year}`, stored);

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('media')
    .insert({
      bucket: 'media',
      path,
      url: publicUrl(path),
      kind,
      alt: (options.alt ?? '').trim().slice(0, 300),
      width,
      height,
      blurhash,
      mime: stored.mime,
      size_bytes: stored.size,
      folder,
      created_by: options.userId,
    })
    .select('*')
    .single();
  if (error || !data) {
    // never leave an orphan object behind
    await supabase.storage.from('media').remove([path]);
    throw new Error(`Could not save the media record: ${error?.message ?? 'unknown error'}`);
  }
  return toMediaItem(data);
}
