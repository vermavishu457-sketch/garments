'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Bookmark,
  Copy,
  Ellipsis,
  GripVertical,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getBlockDefinition } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import { cn, stripHtml, truncate } from '@/lib/utils';
import { IconButton } from './fields/FieldRenderer';

/** Short text that tells two blocks of the same type apart in the list. */
export function blockSummary(block: BlockInstance): string {
  for (const key of ['title', 'eyebrow', 'html', 'text', 'body']) {
    const value = block.props[key];
    if (typeof value === 'string' && value.trim() !== '') return truncate(stripHtml(value), 48);
  }
  return '';
}

type TreeProps = {
  blocks: BlockInstance[];
  selectedId: string | null;
  /** ids of blocks whose settings fail validation */
  invalidIds: Set<string>;
  onSelect: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onInsert: (index: number) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onSaveSection: (id: string) => void;
  onVisibility: (id: string, device: 'desktop' | 'mobile', visible: boolean) => void;
};

/**
 * Left panel: the page's sections in order. Drag the handle (or focus it and
 * use Space + arrow keys) to reorder; "+" between rows opens the block picker.
 */
export function BlockTree(props: TreeProps) {
  const { blocks, onMove, onInsert } = props;
  const dndId = useId();
  const [dragging, setDragging] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = blocks.map((block) => block.id);

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(false);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onMove(from, to);
  };

  if (blocks.length === 0) {
    return (
      <div className="p-4 text-center">
        <p className="text-sm text-muted-foreground">This page has no sections yet.</p>
        <button
          type="button"
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-md border border-dashed border-foreground/30 px-4 text-sm font-semibold hover:border-foreground hover:bg-foreground/5"
          onClick={() => onInsert(0)}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add the first section
        </button>
      </div>
    );
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => setDragging(true)}
      onDragCancel={() => setDragging(false)}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className="px-2 pb-3" aria-label="Page sections">
          {blocks.map((block, index) => (
            <li key={block.id}>
              <InsertButton index={index} hidden={dragging} onInsert={onInsert} />
              <TreeRow {...props} block={block} index={index} />
            </li>
          ))}
          <li>
            <InsertButton index={blocks.length} hidden={dragging} onInsert={onInsert} last />
          </li>
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function InsertButton({
  index,
  hidden,
  last,
  onInsert,
}: {
  index: number;
  hidden: boolean;
  last?: boolean;
  onInsert: (index: number) => void;
}) {
  return (
    <div
      className={cn(
        'group/insert relative flex items-center',
        last ? 'h-11 pt-1' : 'h-3',
        hidden && 'invisible',
      )}
    >
      <button
        type="button"
        aria-label={last ? 'Add a section at the end' : `Add a section at position ${index + 1}`}
        title="Add section"
        className={cn(
          'absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 items-center justify-center gap-1.5 rounded-md text-xs font-semibold',
          last
            ? 'h-9 border border-dashed border-foreground/30 text-muted-foreground hover:border-foreground hover:text-foreground'
            : // between rows: a thin line with a "+" that appears on hover / keyboard focus (always visible on touch)
              'h-5 opacity-0 focus-visible:opacity-100 group-hover/insert:opacity-100 max-lg:opacity-60',
        )}
        onClick={() => onInsert(index)}
      >
        {last ? null : <span className="absolute inset-x-1 top-1/2 h-px bg-brand" aria-hidden="true" />}
        <span
          className={cn(
            'relative grid place-items-center',
            !last && 'size-5 rounded-full bg-brand text-brand-foreground',
          )}
        >
          <Plus className={last ? 'size-4' : 'size-3.5'} aria-hidden="true" />
        </span>
        {last ? 'Add section' : null}
      </button>
    </div>
  );
}

function TreeRow({
  block,
  index,
  selectedId,
  invalidIds,
  onSelect,
  onDuplicate,
  onDelete,
  onSaveSection,
  onVisibility,
}: TreeProps & { block: BlockInstance; index: number }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: block.id });
  const definition = getBlockDefinition(block.type);
  const label = definition?.label ?? block.type;
  const summary = blockSummary(block);
  const selected = selectedId === block.id;
  const invalid = invalidIds.has(block.id);
  const hidden = !block.visibility.desktop && !block.visibility.mobile;
  const rowRef = useRef<HTMLDivElement | null>(null);

  // Selecting a block in the preview scrolls its row into view here.
  useEffect(() => {
    if (selected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        rowRef.current = node;
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex items-center rounded-md border bg-card text-sm',
        selected ? 'border-ink ring-1 ring-ink' : 'border-border hover:border-foreground/40',
        invalid && !selected && 'border-destructive',
        isDragging && 'relative z-20 shadow-lift',
        hidden && 'opacity-60',
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${label} (position ${index + 1}). Press Space, then use the arrow keys.`}
        className="grid h-11 w-7 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        className="min-h-11 min-w-0 flex-1 py-1 text-left"
        onClick={() => onSelect(block.id)}
      >
        <span className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{label}</span>
          {invalid ? (
            <TriangleAlert className="size-3.5 shrink-0 text-destructive" aria-label="Has invalid settings" />
          ) : null}
        </span>
        {summary ? <span className="block truncate text-xs text-muted-foreground">{summary}</span> : null}
      </button>
      <VisibilityToggle
        device="desktop"
        label={label}
        visible={block.visibility.desktop}
        onChange={(visible) => onVisibility(block.id, 'desktop', visible)}
      />
      <VisibilityToggle
        device="mobile"
        label={label}
        visible={block.visibility.mobile}
        onChange={(visible) => onVisibility(block.id, 'mobile', visible)}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={`More actions for ${label}`}>
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onDuplicate(block.id)}>
            <Copy className="size-4" aria-hidden="true" />
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onSaveSection(block.id)}>
            <Bookmark className="size-4" aria-hidden="true" />
            Save as reusable section
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            destructive
            onSelect={() => {
              if (window.confirm(`Delete this “${label}” section?`)) onDelete(block.id);
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function VisibilityToggle({
  device,
  label,
  visible,
  onChange,
}: {
  device: 'desktop' | 'mobile';
  label: string;
  visible: boolean;
  onChange: (visible: boolean) => void;
}) {
  const Icon = device === 'desktop' ? Monitor : Smartphone;
  const text = `${visible ? 'Hide' : 'Show'} ${label} on ${device}`;
  return (
    <button
      type="button"
      aria-pressed={visible}
      aria-label={text}
      title={`${visible ? 'Shown' : 'Hidden'} on ${device} – click to ${visible ? 'hide' : 'show'}`}
      className={cn(
        'relative grid size-8 shrink-0 place-items-center rounded-md transition-colors hover:bg-foreground/10 max-lg:size-11',
        visible ? 'text-foreground' : 'text-muted-foreground/50',
      )}
      onClick={() => onChange(!visible)}
    >
      <Icon className="size-4" aria-hidden="true" />
      {visible ? null : <span className="absolute h-px w-5 rotate-45 bg-current" aria-hidden="true" />}
    </button>
  );
}
