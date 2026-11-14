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
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Pencil, Trash } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { deleteCategory, reorderCategories } from '@/lib/admin/catalog/taxonomy-actions';
import type { CategoryListRow } from '@/lib/admin/catalog/types';
import { cn } from '@/lib/utils';
import { useSave } from './fields';
import { Thumb } from './Thumb';

const ROOT = 'root';

/**
 * Category tree. Each group of siblings is its own sortable list: dragging changes
 * the order inside a parent (saved immediately); moving a category to another
 * parent is done in its form, which keeps the drag interaction simple on phones.
 */
export function CategoryTree({ rows }: { rows: CategoryListRow[] }) {
  // optimistic order per parent, reconciled with the server rows on every render
  const [order, setOrder] = useState<Record<string, string[]>>({});
  const { run } = useSave();
  const ids = new Set(rows.map((row) => row.id));
  const byId = new Map(rows.map((row) => [row.id, row]));

  const childrenOf = (parentKey: string): CategoryListRow[] => {
    const server = rows.filter(
      (row) => (row.parent_id && ids.has(row.parent_id) ? row.parent_id : ROOT) === parentKey,
    );
    const local = (order[parentKey] ?? []).filter((id) => server.some((row) => row.id === id));
    const rest = server.filter((row) => !local.includes(row.id));
    return [...local.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : [])), ...rest];
  };

  const onReorder = (parentKey: string, next: string[]) => {
    const previous = order[parentKey];
    setOrder((current) => ({ ...current, [parentKey]: next }));
    run(() => reorderCategories({ ids: next }), {
      onError: () => setOrder((current) => ({ ...current, [parentKey]: previous ?? [] })),
    });
  };

  return <Group parentKey={ROOT} depth={0} childrenOf={childrenOf} onReorder={onReorder} />;
}

function Group({
  parentKey,
  depth,
  childrenOf,
  onReorder,
}: {
  parentKey: string;
  depth: number;
  childrenOf: (parentKey: string) => CategoryListRow[];
  onReorder: (parentKey: string, ids: string[]) => void;
}) {
  const items = childrenOf(parentKey);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (items.length === 0 || depth > 6) return null;

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((item) => item.id === active.id);
    const to = items.findIndex((item) => item.id === over.id);
    if (from === -1 || to === -1) return;
    onReorder(
      parentKey,
      arrayMove(items, from, to).map((item) => item.id),
    );
  };

  return (
    // a fixed id keeps dnd-kit's aria ids identical on the server and the client
    <DndContext
      id={`categories-${parentKey}`}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        <ul className={cn('space-y-2', depth > 0 && 'ml-5 mt-2 border-l border-border pl-4 sm:ml-8')}>
          {items.map((row) => (
            <Row key={row.id} row={row}>
              <Group parentKey={row.id} depth={depth + 1} childrenOf={childrenOf} onReorder={onReorder} />
            </Row>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function Row({ row, children }: { row: CategoryListRow; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10')}
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 shadow-soft',
          isDragging && 'shadow-lift',
          !row.is_active && 'opacity-70',
        )}
      >
        <button
          type="button"
          className="grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground active:cursor-grabbing"
          aria-label={`Reorder ${row.name_en}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </button>
        <Thumb src={row.image} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Link href={`/admin/categories/${row.id}`} className="hover:underline">
              {row.name_en}
            </Link>
            {row.name_hi ? (
              <span lang="hi" className="font-normal text-muted-foreground">
                {row.name_hi}
              </span>
            ) : (
              <Badge variant="warning">No Hindi name</Badge>
            )}
            {!row.is_active ? <Badge variant="neutral">Inactive</Badge> : null}
            {row.is_demo ? <Badge variant="outline">Demo</Badge> : null}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <span className="font-mono">/{row.slug}</span> ·{' '}
            <Link href={`/admin/products?category=${row.id}`} className="hover:underline">
              {row.product_count} product{row.product_count === 1 ? '' : 's'}
            </Link>
            {row.default_moq ? ` · MOQ ${row.default_moq}` : ''}
            {row.default_lead_time_days !== null ? ` · ${row.default_lead_time_days} days` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon-sm">
            <Link href={`/admin/categories/${row.id}`} aria-label={`Edit ${row.name_en}`}>
              <Pencil aria-hidden="true" />
            </Link>
          </Button>
          <ActionButton
            variant="ghost"
            size="icon-sm"
            action={() => deleteCategory(row.id)}
            confirm={`Delete the category “${row.name_en}”? Its FAQs are deleted too. This cannot be undone.`}
            aria-label={`Delete ${row.name_en}`}
          >
            <Trash aria-hidden="true" />
          </ActionButton>
        </div>
      </div>
      {children}
    </li>
  );
}
