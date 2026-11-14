/** Media library types + constants shared by server actions and client components (isomorphic). */

export type MediaKind = 'image' | 'video' | 'document';

export type MediaItem = {
  id: string;
  url: string;
  path: string;
  kind: MediaKind;
  alt: string;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  mime: string | null;
  sizeBytes: number | null;
  focalX: number;
  focalY: number;
  folder: string;
  createdAt: string;
};

export type MediaPage = {
  items: MediaItem[];
  total: number;
  page: number;
  pageSize: number;
  folders: string[];
};

export type MediaListInput = {
  q?: string;
  kind?: MediaKind | '';
  folder?: string;
  page?: number;
  pageSize?: number;
};

/** Suggested folders (any lower-case name is accepted; these keep the library tidy). */
export const MEDIA_FOLDERS = ['general', 'products', 'pages', 'blog', 'factory', 'brand', 'logos'] as const;

/**
 * Files up to this size go through one Server Action call. Larger files (videos, PDFs,
 * camera originals) are sent straight to Supabase Storage with a signed upload URL,
 * because serverless platforms cap request bodies (Vercel: 4.5 MB) below our 50 MB limit.
 */
export const DIRECT_UPLOAD_THRESHOLD = 4 * 1024 * 1024;
export const MEDIA_MAX_BYTES = 50 * 1024 * 1024;

export const MEDIA_ACCEPT =
  'image/jpeg,image/png,image/webp,image/avif,image/svg+xml,video/mp4,video/webm,application/pdf';

export function cleanFolder(input: string | null | undefined): string {
  const folder = (input ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return folder || 'general';
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
