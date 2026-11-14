'use client';

import { Copy, ExternalLink, Trash2 } from 'lucide-react';
import { useId, useState, useTransition, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { deleteMediaAction, updateMediaAction } from '@/lib/media/actions';
import { formatBytes, type MediaItem } from '@/lib/media/types';
import { formatDate } from '@/lib/utils';
import { MediaThumb } from './MediaBrowser';

/**
 * Details of one library file: preview, alt text, focal point (click the image),
 * folder, technical info, copy URL, delete. With `onPick` it doubles as the
 * confirmation step of the picker and enforces alt text on images.
 *
 * Mount it with `key={item.id}` so the draft resets when another file is selected.
 */
export function MediaDetail({
  item,
  folders = [],
  onSaved,
  onDeleted,
  onPick,
  pickLabel = 'Use this file',
  footer,
}: {
  item: MediaItem;
  folders?: string[];
  onSaved: (item: MediaItem) => void;
  onDeleted?: (id: string) => void;
  onPick?: (item: MediaItem) => void;
  pickLabel?: string;
  footer?: ReactNode;
}) {
  const id = useId();
  const [alt, setAlt] = useState(item.alt);
  const [folder, setFolder] = useState(item.folder);
  const [focal, setFocal] = useState({ x: item.focalX, y: item.focalY });
  const [pending, startTransition] = useTransition();
  const [deleting, startDelete] = useTransition();

  const isImage = item.kind === 'image';
  const dirty =
    alt.trim() !== item.alt || folder !== item.folder || focal.x !== item.focalX || focal.y !== item.focalY;
  const altMissing = isImage && !alt.trim();
  const ratio = item.width && item.height ? item.width / item.height : 4 / 3;

  function save(then?: (saved: MediaItem) => void) {
    startTransition(async () => {
      const response = await updateMediaAction({
        id: item.id,
        alt: alt.trim(),
        folder,
        focalX: focal.x,
        focalY: focal.y,
      });
      if (!response.ok) {
        toast.error(response.error);
        return;
      }
      onSaved(response.data);
      if (then) then(response.data);
      else toast.success('Saved');
    });
  }

  function pickFocal(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, Math.round(value * 100) / 100));
    setFocal({
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    });
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(item.url);
      toast.success('URL copied');
    } catch {
      toast.error('Could not copy. Select the URL and copy it manually.');
    }
  }

  return (
    <div className="space-y-4 text-sm">
      {/* preview */}
      {isImage ? (
        <div>
          <div
            role="presentation"
            onClick={pickFocal}
            className="relative mx-auto cursor-crosshair overflow-hidden rounded-lg border border-border bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:16px_16px]"
            style={{ aspectRatio: String(ratio), width: `min(100%, ${Math.round(300 * ratio)}px)` }}
          >
            <MediaThumb url={item.url} alt={alt} sizes="(min-width: 1024px) 400px, 90vw" contain />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand/80 shadow-[0_0_0_1px_rgb(0_0_0/0.5)]"
              style={{ left: `${focal.x * 100}%`, top: `${focal.y * 100}%` }}
            />
          </div>
          <fieldset className="mt-3">
            <legend className="text-xs font-medium text-muted-foreground">
              Focal point: click the image, or use the sliders. Crops keep this spot in view.
            </legend>
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              {(['x', 'y'] as const).map((axis) => (
                <label key={axis} className="flex items-center gap-2 text-xs text-muted-foreground">
                  {axis === 'x' ? 'Left–right' : 'Top–bottom'}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(focal[axis] * 100)}
                    onChange={(event) =>
                      setFocal((f) => ({ ...f, [axis]: Number(event.target.value) / 100 }))
                    }
                    className="min-w-0 flex-1 accent-[rgb(var(--ink-900))]"
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      ) : item.kind === 'video' ? (
        <video src={item.url} controls preload="metadata" className="max-h-72 w-full rounded-lg bg-ink" />
      ) : (
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 rounded-lg border border-border bg-paper-200 px-4 py-6 font-medium hover:border-foreground/40"
        >
          <ExternalLink className="size-4" aria-hidden="true" />
          Open document
        </a>
      )}

      {/* editable */}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-alt`} className="block text-sm font-medium">
          Alt text {isImage ? <span className="text-brand-strong">*</span> : null}
        </label>
        <Textarea
          id={`${id}-alt`}
          value={alt}
          onChange={(event) => setAlt(event.target.value)}
          maxLength={300}
          rows={2}
          className="min-h-[64px]"
          aria-invalid={altMissing || undefined}
          placeholder={
            isImage ? 'Describe what the photo shows, e.g. “Navy polo t-shirt, front view”' : 'Title'
          }
        />
        {altMissing ? (
          <p className="text-xs font-medium text-amber-800">
            Required before this image can be used: it is read by screen readers and search engines.
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-folder`} className="block text-sm font-medium">
          Folder
        </label>
        <Input
          id={`${id}-folder`}
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          list={`${id}-folders`}
          className="h-10"
        />
        <datalist id={`${id}-folders`}>
          {folders.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>

      {/* info */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <Info
          label="Dimensions"
          value={item.width && item.height ? `${item.width} × ${item.height} px` : '—'}
        />
        <Info label="Size" value={formatBytes(item.sizeBytes)} />
        <Info label="Type" value={item.mime ?? item.kind} />
        <Info label="Uploaded" value={formatDate(item.createdAt)} />
      </dl>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          value={item.url}
          aria-label="File URL"
          className="h-9 flex-1 text-xs"
          onFocus={(e) => e.target.select()}
        />
        <Button type="button" variant="outline" size="icon-sm" onClick={copyUrl} aria-label="Copy URL">
          <Copy aria-hidden="true" />
        </Button>
      </div>

      {/* actions */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {onPick ? (
          <Button
            type="button"
            variant="brand"
            size="sm"
            loading={pending}
            disabled={altMissing}
            onClick={() => (dirty ? save(onPick) : onPick(item))}
          >
            {pickLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          variant={onPick ? 'outline' : 'default'}
          size="sm"
          loading={pending && !onPick}
          disabled={!dirty || pending}
          onClick={() => save()}
        >
          Save changes
        </Button>
        {onDeleted ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto text-destructive hover:bg-red-50"
            loading={deleting}
            onClick={() => {
              if (
                !window.confirm(
                  'Delete this file permanently?\n\nPages, products or posts that still use its URL will show a broken image. This cannot be undone.',
                )
              )
                return;
              startDelete(async () => {
                const response = await deleteMediaAction(item.id);
                if (!response.ok) {
                  toast.error(response.error);
                  return;
                }
                toast.success('File deleted');
                onDeleted(item.id);
              });
            }}
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        ) : null}
      </div>
      {footer}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{value}</dd>
    </div>
  );
}
