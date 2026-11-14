'use client';

import { ImagePlus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { SortableList } from '@/components/admin/content/SortableList';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import type { MediaItem, MediaKind } from '@/lib/media/types';
import { cn } from '@/lib/utils';
import { MediaBrowser, MediaThumb } from './MediaBrowser';
import { MediaDetail } from './MediaDetail';

/** CONTRACT (implemented by the admin content module; used by the product editor and the page builder). */
export type PickedMedia = {
  url: string;
  alt: string;
  width?: number;
  height?: number;
  blurhash?: string | null;
};

const toPicked = (item: MediaItem): PickedMedia => ({
  url: item.url,
  alt: item.alt,
  width: item.width ?? undefined,
  height: item.height ?? undefined,
  blurhash: item.blurhash,
});

const KIND_NOUN: Record<MediaKind, string> = { image: 'image', video: 'video', document: 'document' };

/**
 * Library dialog: browse / search / upload on the left, the selected file's details
 * on the right. An image can only be confirmed once it has alt text (saved back to
 * the library, so it is written once and reused everywhere).
 * `keepOpen` (gallery mode) lets the editor add several files in one visit.
 */
function MediaDialog({
  open,
  onOpenChange,
  kind,
  onPick,
  keepOpen = false,
  addedCount = 0,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: MediaKind;
  onPick: (media: PickedMedia) => void;
  keepOpen?: boolean;
  addedCount?: number;
}) {
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [reload, setReload] = useState(0);
  const noun = KIND_NOUN[kind];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl gap-5 p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>
            {keepOpen ? `Add ${noun}s` : `Choose ${kind === 'image' ? 'an' : 'a'} ${noun}`}
          </DialogTitle>
          <DialogDescription>
            Pick a file from the media library or upload a new one.
            {kind === 'image' ? ' Images need alt text before they can be used.' : ''}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <MediaBrowser
              lockKind={kind}
              selectedId={selected?.id ?? null}
              onSelect={setSelected}
              onUploaded={(items) => setSelected(items[0] ?? null)}
              reloadSignal={reload}
              pageSize={24}
            />
            <aside className="lg:border-l lg:border-border lg:pl-6">
              {selected ? (
                <MediaDetail
                  key={selected.id}
                  item={selected}
                  onSaved={(item) => {
                    setSelected(item);
                    setReload((n) => n + 1);
                  }}
                  pickLabel={keepOpen ? `Add this ${noun}` : `Use this ${noun}`}
                  onPick={(item) => {
                    onPick(toPicked(item));
                    if (keepOpen) setSelected(null);
                    else onOpenChange(false);
                  }}
                />
              ) : (
                <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                  Select a file to see its details.
                </p>
              )}
              {keepOpen ? (
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4 text-sm">
                  <span className="text-muted-foreground" aria-live="polite">
                    {addedCount} in the gallery
                  </span>
                  <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
                    Done
                  </Button>
                </div>
              ) : null}
            </aside>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Pick one file from the media library (or upload a new one). Alt text is required for images. */
export function MediaPicker({
  value,
  onChange,
  label,
  kind = 'image',
}: {
  value: PickedMedia | null;
  onChange: (media: PickedMedia | null) => void;
  label?: string;
  kind?: 'image' | 'video' | 'document';
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const noun = KIND_NOUN[kind];

  return (
    <div className="space-y-1.5">
      {label ? <p className="text-sm font-medium text-foreground">{label}</p> : null}
      {value?.url ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-2.5">
          <div className="relative size-20 shrink-0 overflow-hidden rounded-md border border-border bg-paper-200">
            <MediaThumb url={value.url} alt="" kind={kind} sizes="80px" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            {kind === 'image' ? (
              <div>
                <label htmlFor={`${id}-alt`} className="sr-only">
                  Alt text
                </label>
                <Input
                  id={`${id}-alt`}
                  value={value.alt}
                  onChange={(event) => onChange({ ...value, alt: event.target.value })}
                  placeholder="Alt text (required)"
                  aria-invalid={!value.alt.trim() || undefined}
                  className="h-9"
                />
              </div>
            ) : (
              <p className="truncate text-xs text-muted-foreground">{value.alt || value.url}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
                Replace
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
                Remove
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-3 rounded-lg border border-dashed border-foreground/25 bg-card px-4 py-4 text-left text-sm transition-colors hover:border-foreground/60"
        >
          <ImagePlus className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            <span className="font-semibold">
              Choose {kind === 'image' ? 'an' : 'a'} {noun}
            </span>
            <span className="block text-xs text-muted-foreground">
              From the media library, or upload a new one
            </span>
          </span>
        </button>
      )}
      <MediaDialog open={open} onOpenChange={setOpen} kind={kind} onPick={onChange} />
    </div>
  );
}

/**
 * URL-only variant for fields that store just the file address (brand logo, default
 * share image, avatars, client logos) and take their alt text from elsewhere.
 * The library still requires alt text on the file itself before it can be chosen.
 */
export function MediaUrlPicker({
  value,
  onChange,
  label,
  hint,
  kind = 'image',
  contain = false,
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  label?: string;
  hint?: string;
  kind?: 'image' | 'video' | 'document';
  /** show the whole image (logos) instead of a cropped square */
  contain?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1.5">
      {label ? <p className="text-sm font-medium text-foreground">{label}</p> : null}
      <div className="flex items-center gap-3">
        <div
          className={cn(
            'relative h-16 shrink-0 overflow-hidden rounded-md border border-border',
            contain ? 'w-28 bg-white' : 'w-16 bg-paper-200',
          )}
        >
          {value ? (
            <MediaThumb
              url={value}
              alt=""
              kind={kind}
              sizes="112px"
              contain={contain}
              className={contain ? 'p-1.5' : undefined}
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-muted-foreground">
              <ImagePlus className="size-5" aria-hidden="true" />
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            {value ? 'Replace' : `Choose ${KIND_NOUN[kind]}`}
          </Button>
          {value ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <MediaDialog open={open} onOpenChange={setOpen} kind={kind} onPick={(media) => onChange(media.url)} />
    </div>
  );
}

/** Pick several images, drag to reorder, edit alt text. */
export function MediaGalleryPicker({
  value,
  onChange,
  max,
}: {
  value: PickedMedia[];
  onChange: (media: PickedMedia[]) => void;
  max?: number;
}) {
  const [open, setOpen] = useState(false);
  const full = max !== undefined && value.length >= max;
  // the URL is the identity of a gallery entry (the same file is never listed twice)
  const items = value.map((media) => ({ ...media, id: media.url }));

  function add(media: PickedMedia) {
    if (value.some((existing) => existing.url === media.url)) {
      toast.info('This image is already in the gallery.');
      return;
    }
    if (full) {
      toast.error(`You can add up to ${max} images.`);
      return;
    }
    onChange([...value, media]);
    if (max !== undefined && value.length + 1 >= max) setOpen(false);
  }

  return (
    <div className="space-y-3">
      {items.length > 0 ? (
        <SortableList
          items={items}
          layout="grid"
          onReorder={(next) => onChange(next.map(({ id: _id, ...media }) => media))}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          itemClassName="rounded-lg border border-border bg-card"
          renderItem={(item, handle, index) => (
            <div className="p-2">
              <div className="relative aspect-square overflow-hidden rounded-md bg-paper-200">
                <MediaThumb url={item.url} alt="" sizes="(min-width: 1024px) 200px, 45vw" />
                <span className="absolute left-1.5 top-1.5 rounded bg-ink/80 px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums text-paper">
                  {index + 1}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1">
                {handle}
                <Input
                  value={item.alt}
                  onChange={(event) =>
                    onChange(
                      value.map((media, i) => (i === index ? { ...media, alt: event.target.value } : media)),
                    )
                  }
                  placeholder="Alt text (required)"
                  aria-label={`Alt text for image ${index + 1}`}
                  aria-invalid={!item.alt.trim() || undefined}
                  className="h-9 min-w-0 flex-1 px-2 text-xs md:text-xs"
                />
                <button
                  type="button"
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                  aria-label={`Remove image ${index + 1}`}
                  className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={full} onClick={() => setOpen(true)}>
          <ImagePlus aria-hidden="true" />
          Add images
        </Button>
        <p className={cn('text-xs text-muted-foreground', items.length === 0 && 'italic')}>
          {items.length === 0
            ? 'No images yet.'
            : `${items.length}${max !== undefined ? ` of ${max}` : ''} image${items.length === 1 ? '' : 's'} · drag to reorder`}
        </p>
      </div>
      <MediaDialog
        open={open}
        onOpenChange={setOpen}
        kind="image"
        onPick={add}
        keepOpen
        addedCount={value.length}
      />
    </div>
  );
}
