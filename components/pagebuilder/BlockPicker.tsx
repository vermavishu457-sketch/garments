'use client';

import { Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import { deleteSavedSection, listSavedSections } from '@/lib/pagebuilder/actions';
import { BLOCK_CATEGORY_LABELS, type BlockCategory } from '@/lib/pagebuilder/define';
import { BLOCK_DEFINITIONS, getBlockDefinition } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import type { SavedSection } from '@/lib/pagebuilder/validation';
import { cn } from '@/lib/utils';
import { BlockThumb } from './BlockThumb';
import { blockSummary } from './BlockTree';
import { IconButton } from './fields/FieldRenderer';

const CATEGORIES = Object.keys(BLOCK_CATEGORY_LABELS) as BlockCategory[];

/**
 * "Add section" dialog: every registered block with a wireframe thumbnail,
 * searchable and grouped by category, plus the saved reusable sections.
 * Admin-only blocks (custom HTML …) are offered to admins only.
 */
export function BlockPicker({
  open,
  onOpenChange,
  isAdmin,
  onPick,
  onPickSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin: boolean;
  onPick: (type: string) => void;
  onPickSaved: (block: BlockInstance) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl content-start gap-3 sm:h-[min(44rem,90dvh)] sm:grid-rows-[auto_minmax(0,1fr)] sm:overflow-hidden">
        <DialogHeader>
          <DialogTitle>Add a section</DialogTitle>
          <DialogDescription>Pick a block type, or reuse a section you saved earlier.</DialogDescription>
        </DialogHeader>
        {/* mounted per opening, so search + saved sections are always fresh */}
        {open ? <PickerBody isAdmin={isAdmin} onPick={onPick} onPickSaved={onPickSaved} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PickerBody({
  isAdmin,
  onPick,
  onPickSaved,
}: {
  isAdmin: boolean;
  onPick: (type: string) => void;
  onPickSaved: (block: BlockInstance) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<BlockCategory | 'all'>('all');
  const [saved, setSaved] = useState<SavedSection[] | null>(null);

  useEffect(() => {
    let alive = true;
    void listSavedSections().then((result) => {
      if (alive) setSaved(result.ok ? result.data : []);
    });
    return () => {
      alive = false;
    };
  }, []);

  const term = query.trim().toLowerCase();
  const blocks = useMemo(
    () =>
      BLOCK_DEFINITIONS.filter((d) => isAdmin || !d.adminOnly)
        .filter((d) => category === 'all' || d.category === category)
        .filter(
          (d) =>
            term === '' ||
            `${d.label} ${d.description} ${BLOCK_CATEGORY_LABELS[d.category]} ${d.type}`
              .toLowerCase()
              .includes(term),
        ),
    [isAdmin, category, term],
  );
  const savedMatches = (saved ?? []).filter(
    (section) =>
      (isAdmin || !getBlockDefinition(section.block.type)?.adminOnly) &&
      (term === '' || section.name.toLowerCase().includes(term)),
  );

  const removeSaved = async (section: SavedSection) => {
    if (
      !window.confirm(
        `Delete the saved section “${section.name}”? Pages that already use it keep their copy.`,
      )
    )
      return;
    const result = await deleteSavedSection(section.id);
    if (result.ok) {
      setSaved((list) => (list ?? []).filter((s) => s.id !== section.id));
      toast.success('Saved section deleted');
    } else toast.error(result.error);
  };

  return (
    <Tabs defaultValue="blocks" className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList>
          <TabsTrigger value="blocks">Blocks</TabsTrigger>
          <TabsTrigger value="saved">Saved sections{saved?.length ? ` (${saved.length})` : ''}</TabsTrigger>
        </TabsList>
        <div className="relative min-w-[12rem] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            autoFocus
            className="h-10 pl-9"
            placeholder="Search sections…"
            aria-label="Search sections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <TabsContent value="blocks" className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
          {(['all', ...CATEGORIES] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={category === key}
              className={cn(
                'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors',
                category === key
                  ? 'border-ink bg-ink text-paper'
                  : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground',
              )}
              onClick={() => setCategory(key)}
            >
              {key === 'all' ? 'All' : BLOCK_CATEGORY_LABELS[key]}
            </button>
          ))}
        </div>
        {blocks.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No block matches “{query}”.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {blocks.map((definition) => (
              <li key={definition.type}>
                <button
                  type="button"
                  className="group flex h-full w-full flex-col overflow-hidden rounded-lg border border-border bg-card text-left transition-colors hover:border-foreground focus-visible:border-foreground"
                  onClick={() => onPick(definition.type)}
                >
                  <BlockThumb
                    kind={definition.thumb}
                    className="aspect-[5/3] w-full border-b border-border"
                  />
                  <span className="flex flex-1 flex-col gap-1 p-3">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      {definition.label}
                      {definition.adminOnly ? <Badge variant="neutral">Admin</Badge> : null}
                    </span>
                    <span className="text-xs leading-snug text-muted-foreground">
                      {definition.description}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="saved" className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        {saved === null ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading saved sections…</p>
        ) : savedMatches.length === 0 ? (
          <p className="mx-auto max-w-sm py-10 text-center text-sm text-muted-foreground">
            {saved.length === 0
              ? 'No saved sections yet. Open the ⋯ menu of any section in the list and choose “Save as reusable section”.'
              : `No saved section matches “${query}”.`}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {savedMatches.map((section) => {
              const definition = getBlockDefinition(section.block.type);
              return (
                <li key={section.id} className="relative">
                  <button
                    type="button"
                    disabled={!definition}
                    className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-border bg-card text-left transition-colors hover:border-foreground focus-visible:border-foreground disabled:opacity-50"
                    onClick={() => onPickSaved(section.block)}
                  >
                    <BlockThumb
                      kind={definition?.thumb ?? 'text'}
                      className="aspect-[5/3] w-full border-b border-border"
                    />
                    <span className="flex flex-1 flex-col gap-1 p-3 pr-10">
                      <span className="text-sm font-semibold">{section.name}</span>
                      <span className="text-xs leading-snug text-muted-foreground">
                        {definition?.label ?? `Unknown block “${section.block.type}”`}
                        {blockSummary(section.block) ? ` · ${blockSummary(section.block)}` : ''}
                      </span>
                    </span>
                  </button>
                  <IconButton
                    label={`Delete saved section ${section.name}`}
                    className="absolute bottom-2 right-2"
                    onClick={() => void removeSaved(section)}
                  >
                    <Trash2 />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}
      </TabsContent>
    </Tabs>
  );
}
