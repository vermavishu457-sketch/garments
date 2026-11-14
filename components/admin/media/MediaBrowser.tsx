'use client';

import { AlertTriangle, Check, FileText, Film, Search, UploadCloud } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { publicEnv } from '@/lib/env';
import { listMediaAction } from '@/lib/media/actions';
import { MEDIA_ACCEPT, cleanFolder, type MediaItem, type MediaKind, type MediaPage } from '@/lib/media/types';
import { cn } from '@/lib/utils';
import { uploadFile, type UploadState } from './upload';

const STORAGE_PREFIX = publicEnv.NEXT_PUBLIC_SUPABASE_URL
  ? `${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`
  : null;

/**
 * Square thumbnail. Library files go through next/image (small AVIF/WebP thumbnails
 * instead of the 2400 px master); anything else (external URL, SVG) is shown as-is.
 */
export function MediaThumb({
  url,
  alt = '',
  kind = 'image',
  sizes = '160px',
  className,
  contain = false,
}: {
  url: string;
  alt?: string;
  kind?: MediaKind;
  sizes?: string;
  className?: string;
  contain?: boolean;
}) {
  if (kind !== 'image') {
    const Icon = kind === 'video' ? Film : FileText;
    return (
      <span className={cn('absolute inset-0 grid place-items-center bg-ink text-paper/70', className)}>
        <Icon className="size-7" aria-hidden="true" />
        <span className="sr-only">{alt || kind}</span>
      </span>
    );
  }
  const isSvg = url.split('?')[0]!.endsWith('.svg');
  const optimisable =
    !isSvg && (url.startsWith('/') || (STORAGE_PREFIX !== null && url.startsWith(STORAGE_PREFIX)));
  return (
    <Image
      src={url}
      alt={alt}
      fill
      sizes={sizes}
      quality={60}
      unoptimized={!optimisable}
      className={cn(contain ? 'object-contain' : 'object-cover', className)}
    />
  );
}

type Query = { q: string; kind: MediaKind | ''; folder: string; page: number };
const keyOf = (query: Query, tick: number) => JSON.stringify([query, tick]);

/**
 * Library grid with search, kind + folder filters, pagination and drag-and-drop
 * multi-upload. Used by the Media library page and inside the picker dialog.
 */
export function MediaBrowser({
  initial,
  lockKind,
  selectedId,
  onSelect,
  onUploaded,
  reloadSignal = 0,
  pageSize = 36,
  className,
}: {
  /** first page rendered on the server (library page); the dialog loads on open */
  initial?: MediaPage;
  /** restrict to one kind (pickers) */
  lockKind?: MediaKind;
  selectedId?: string | null;
  onSelect: (item: MediaItem) => void;
  onUploaded?: (items: MediaItem[]) => void;
  /** bump to reload after an edit / delete made outside this component */
  reloadSignal?: number;
  pageSize?: number;
  className?: string;
}) {
  const inputId = useId();
  const [query, setQuery] = useState<Query>({ q: '', kind: lockKind ?? '', folder: '', page: 1 });
  const [tick, setTick] = useState(0);
  const key = keyOf(query, tick + reloadSignal);
  const [result, setResult] = useState<{ key: string; data: MediaPage | null; error: string | null }>({
    key: initial ? key : '',
    data: initial ?? null,
    error: null,
  });
  const loadedKey = useRef(result.key);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [uploadFolder, setUploadFolder] = useState('general');
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = uploads.some(
    (u) => u.status === 'queued' || u.status === 'uploading' || u.status === 'processing',
  );

  useEffect(() => {
    if (loadedKey.current === key) return;
    let cancelled = false;
    // debounce typing in the search box; filters / paging feel instant
    const timer = setTimeout(
      async () => {
        const response = await listMediaAction({
          q: query.q || undefined,
          kind: query.kind,
          folder: query.folder || undefined,
          page: query.page,
          pageSize,
        });
        if (cancelled) return;
        loadedKey.current = key;
        setResult(
          response.ok
            ? { key, data: response.data, error: null }
            : { key, data: null, error: response.error },
        );
      },
      query.q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, query, pageSize]);

  const loading = result.key !== key;
  const data = result.data;
  const folders = data?.folders ?? [];
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  async function handleFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (files.length === 0 || busy) return;
    const batch: UploadState[] = files.map((file, index) => ({
      id: `${Date.now()}-${index}`,
      name: file.name,
      status: 'queued',
      percent: null,
    }));
    setUploads(batch);
    const done: MediaItem[] = [];
    // one at a time: predictable order, and image processing is CPU-bound on the server
    for (const [index, file] of files.entries()) {
      const id = batch[index]!.id;
      const patch = (next: Partial<UploadState>) =>
        setUploads((current) => current.map((u) => (u.id === id ? { ...u, ...next } : u)));
      const response = await uploadFile(file, cleanFolder(uploadFolder), patch);
      if (response.ok) {
        done.push(response.data);
        patch({ status: 'done', percent: 100 });
      } else {
        patch({ status: 'error', error: response.error });
      }
    }
    if (done.length > 0) {
      toast.success(`${done.length} file${done.length === 1 ? '' : 's'} uploaded`);
      setQuery((current) => ({ ...current, page: 1 }));
      setTick((n) => n + 1);
      onUploaded?.(done);
    }
    if (done.length < files.length) toast.error('Some files could not be uploaded.');
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    void handleFiles(event.dataTransfer.files);
  }

  const finished = uploads.filter((u) => u.status === 'done' || u.status === 'error').length;

  return (
    <div className={cn('space-y-4', className)}>
      {/* upload */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          'rounded-xl border-2 border-dashed px-4 py-5 transition-colors',
          dragOver ? 'border-brand bg-brand-soft/40' : 'border-border bg-card',
        )}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <UploadCloud className="size-7 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-[12rem] flex-1 text-sm">
            <p className="font-semibold">Drop files here to upload</p>
            <p className="text-xs text-muted-foreground">
              JPG, PNG, WebP, AVIF, SVG, MP4, WebM or PDF · up to 50 MB each. Photos are resized and converted
              to WebP automatically.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            Folder
            <Input
              value={uploadFolder}
              onChange={(event) => setUploadFolder(event.target.value)}
              list={`${inputId}-folders`}
              className="h-9 w-32"
              aria-label="Upload to folder"
            />
            <datalist id={`${inputId}-folders`}>
              {folders.map((folder) => (
                <option key={folder} value={folder} />
              ))}
            </datalist>
          </label>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={MEDIA_ACCEPT}
            className="sr-only"
            id={`${inputId}-file`}
            onChange={(event) => {
              if (event.target.files) void handleFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={busy}
            onClick={() => fileInput.current?.click()}
          >
            Choose files
          </Button>
        </div>

        {uploads.length > 0 ? (
          <div className="mt-4 space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {finished} of {uploads.length} done
              </span>
              {!busy ? (
                <button type="button" className="underline underline-offset-2" onClick={() => setUploads([])}>
                  Clear
                </button>
              ) : null}
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={uploads.length}
              aria-valuenow={finished}
            >
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-300"
                style={{ width: `${(finished / uploads.length) * 100}%` }}
              />
            </div>
            <ul className="grid gap-1 text-xs sm:grid-cols-2">
              {uploads.map((upload) => (
                <li key={upload.id} className="flex items-center gap-2 truncate">
                  <span
                    className={cn(
                      'inline-block size-2 shrink-0 rounded-full',
                      upload.status === 'done' && 'bg-emerald-500',
                      upload.status === 'error' && 'bg-red-500',
                      (upload.status === 'uploading' || upload.status === 'processing') &&
                        'animate-pulse bg-amber-500',
                      upload.status === 'queued' && 'bg-foreground/20',
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate">{upload.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {upload.status === 'uploading'
                      ? `${upload.percent ?? 0}%`
                      : upload.status === 'processing'
                        ? 'processing…'
                        : upload.status === 'error'
                          ? upload.error
                          : upload.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query.q}
            onChange={(event) => setQuery((current) => ({ ...current, q: event.target.value, page: 1 }))}
            placeholder="Search alt text or folder…"
            aria-label="Search media"
            className="h-10 pl-9"
          />
        </div>
        {lockKind ? null : (
          <NativeSelect
            value={query.kind}
            onChange={(event) =>
              setQuery((current) => ({ ...current, kind: event.target.value as MediaKind | '', page: 1 }))
            }
            aria-label="File type"
            className="h-10 w-auto"
          >
            <option value="">All types</option>
            <option value="image">Images</option>
            <option value="video">Videos</option>
            <option value="document">Documents</option>
          </NativeSelect>
        )}
        <NativeSelect
          value={query.folder}
          onChange={(event) => setQuery((current) => ({ ...current, folder: event.target.value, page: 1 }))}
          aria-label="Folder"
          className="h-10 w-auto"
        >
          <option value="">All folders</option>
          {folders.map((folder) => (
            <option key={folder} value={folder}>
              {folder}
            </option>
          ))}
        </NativeSelect>
      </div>

      {/* grid */}
      {result.error && !loading ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {result.error}
        </p>
      ) : !data ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6" aria-busy="true">
          {Array.from({ length: 12 }, (_, index) => (
            <div key={index} className="aspect-square animate-pulse rounded-lg bg-foreground/10" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          {query.q || query.folder || (query.kind && !lockKind)
            ? 'No files match these filters.'
            : 'The library is empty. Upload your first file above.'}
        </p>
      ) : (
        <ul
          className={cn(
            'grid grid-cols-3 gap-3 transition-opacity sm:grid-cols-4 lg:grid-cols-6',
            loading && 'opacity-50',
          )}
          aria-busy={loading}
        >
          {data.items.map((item) => {
            const selected = item.id === selectedId;
            const missingAlt = item.kind === 'image' && !item.alt.trim();
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-pressed={selected}
                  aria-label={`${item.alt || 'Untitled file'} (${item.kind}, ${item.folder})`}
                  className={cn(
                    'group relative block aspect-square w-full overflow-hidden rounded-lg border bg-paper-200 text-left outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring',
                    selected ? 'border-ink ring-2 ring-ink' : 'border-border hover:border-foreground/40',
                  )}
                >
                  <MediaThumb
                    url={item.url}
                    alt=""
                    kind={item.kind}
                    sizes="(min-width: 1024px) 180px, 30vw"
                  />
                  {selected ? (
                    <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink text-paper">
                      <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  ) : null}
                  {missingAlt ? (
                    <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[0.625rem] font-semibold text-amber-900">
                      <AlertTriangle className="size-3" aria-hidden="true" />
                      No alt text
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {data && data.total > data.pageSize ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.total)} of{' '}
            {data.total}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={query.page <= 1 || loading}
              onClick={() => setQuery((current) => ({ ...current, page: current.page - 1 }))}
            >
              Previous
            </Button>
            <span className="px-2 tabular-nums">
              {query.page} / {pageCount}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={query.page >= pageCount || loading}
              onClick={() => setQuery((current) => ({ ...current, page: current.page + 1 }))}
            >
              Next
            </Button>
          </div>
        </div>
      ) : data ? (
        <p className="text-xs text-muted-foreground">
          {data.total} file{data.total === 1 ? '' : 's'}
        </p>
      ) : null}
    </div>
  );
}
