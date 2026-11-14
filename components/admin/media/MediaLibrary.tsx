'use client';

import { useState } from 'react';
import type { MediaItem, MediaPage } from '@/lib/media/types';
import { MediaBrowser } from './MediaBrowser';
import { MediaDetail } from './MediaDetail';

/** Admin → Media library: grid + upload on the left, sticky detail panel on the right. */
export function MediaLibrary({ initial, canDelete }: { initial: MediaPage; canDelete: boolean }) {
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [reload, setReload] = useState(0);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <MediaBrowser
        initial={initial}
        selectedId={selected?.id ?? null}
        onSelect={setSelected}
        onUploaded={(items) => setSelected(items[0] ?? null)}
        reloadSignal={reload}
      />
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
          <h2 className="mb-4 font-sans text-[0.9375rem] font-semibold">File details</h2>
          {selected ? (
            <MediaDetail
              key={selected.id}
              item={selected}
              folders={initial.folders}
              onSaved={(item) => {
                setSelected(item);
                setReload((n) => n + 1);
              }}
              onDeleted={
                canDelete
                  ? () => {
                      setSelected(null);
                      setReload((n) => n + 1);
                    }
                  : undefined
              }
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Select a file to edit its alt text and focal point, copy its URL or delete it.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
