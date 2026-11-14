'use client';

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { GripVertical } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import { cn, type ActionResult } from '@/lib/utils';

/**
 * Generic kanban board used by the quote pipeline and the production board.
 *
 *  · Drag a card by its grip (pointer / touch) with @dnd-kit, or
 *  · use the "Move to" select on the card — the keyboard / screen-reader path.
 *
 * Moves are optimistic: the card jumps immediately, the server action validates,
 * and a refused move snaps back with the reason in a toast.
 */
export type KanbanColumn = { id: string; label: string; hint?: string };
export type KanbanItem = { id: string; column: string; title: string };

type Override = { from: string; to: string };

export function Kanban<T extends KanbanItem>({
  columns,
  items,
  renderCard,
  onMove,
  canMove,
  emptyLabel = 'Nothing here',
}: {
  columns: KanbanColumn[];
  items: T[];
  renderCard: (item: T) => ReactNode;
  onMove: (item: T, to: string) => Promise<ActionResult<unknown>>;
  /** client-side pre-check; return a message to refuse the move (the server re-validates) */
  canMove?: (item: T, to: string) => string | null;
  emptyLabel?: string;
}) {
  const router = useRouter();
  const dndId = useId();
  const [, startTransition] = useTransition();
  const [activeId, setActiveId] = useState<string | null>(null);
  // An override only applies while the server still reports the column we moved FROM,
  // so fresh server data always wins and no effect is needed to clear it.
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const columnOf = (item: T) => {
    const override = overrides[item.id];
    return override && override.from === item.column ? override.to : item.column;
  };
  const active = activeId ? items.find((item) => item.id === activeId) : undefined;

  function move(item: T, to: string) {
    const from = columnOf(item);
    if (from === to) return;
    const refusal = canMove?.(item, to);
    if (refusal) {
      toast.error(refusal);
      return;
    }
    setOverrides((current) => ({ ...current, [item.id]: { from: item.column, to } }));
    startTransition(async () => {
      let result: ActionResult<unknown>;
      try {
        result = await onMove(item, to);
      } catch {
        result = { ok: false, error: 'Something went wrong. Please try again.' };
      }
      if (result.ok) {
        if (result.message) toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.error);
        setOverrides((current) => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
      }
    });
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }
  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const item = items.find((i) => i.id === String(event.active.id));
    if (item && event.over) move(item, String(event.over.id));
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="-mx-4 overflow-x-auto px-4 pb-3 lg:-mx-8 lg:px-8" data-lenis-prevent>
        <div
          className="grid min-w-max grid-flow-col gap-3"
          style={{ gridAutoColumns: 'minmax(16.5rem, 1fr)' }}
          role="list"
          aria-label="Board columns"
        >
          {columns.map((column) => {
            const cards = items.filter((item) => columnOf(item) === column.id);
            return (
              <Column key={column.id} column={column} count={cards.length} dragging={Boolean(activeId)}>
                {cards.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                    {emptyLabel}
                  </p>
                ) : (
                  cards.map((item) => (
                    <Card
                      key={item.id}
                      item={item}
                      columns={columns}
                      current={column.id}
                      hidden={activeId === item.id}
                      onSelect={(to) => move(item, to)}
                    >
                      {renderCard(item)}
                    </Card>
                  ))
                )}
              </Column>
            );
          })}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <div className="w-[16.5rem] rounded-lg border border-foreground/40 bg-card p-3 shadow-lift">
            {renderCard(active)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({
  column,
  count,
  dragging,
  children,
}: {
  column: KanbanColumn;
  count: number;
  dragging: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  return (
    <section
      ref={setNodeRef}
      role="listitem"
      aria-label={`${column.label}, ${count} card${count === 1 ? '' : 's'}`}
      className={cn(
        'flex min-h-[12rem] flex-col rounded-xl border bg-foreground/[0.035] p-2.5 transition-colors',
        isOver
          ? 'border-foreground/60 bg-foreground/[0.07]'
          : dragging
            ? 'border-dashed border-foreground/25'
            : 'border-transparent',
      )}
    >
      <header className="mb-2.5 flex items-baseline justify-between gap-2 px-1">
        <h2 className="font-sans text-sm font-semibold tracking-normal">{column.label}</h2>
        <span className="rounded-full bg-foreground/10 px-2 text-xs font-semibold tabular-nums">{count}</span>
      </header>
      {column.hint ? (
        <p className="-mt-1.5 mb-2 px-1 text-[0.6875rem] text-muted-foreground">{column.hint}</p>
      ) : null}
      <div className="flex flex-1 flex-col gap-2">{children}</div>
    </section>
  );
}

function Card({
  item,
  columns,
  current,
  hidden,
  onSelect,
  children,
}: {
  item: KanbanItem;
  columns: KanbanColumn[];
  current: string;
  hidden: boolean;
  onSelect: (to: string) => void;
  children: ReactNode;
}) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: item.id });
  return (
    <article
      ref={setNodeRef}
      className={cn('rounded-lg border border-border bg-card p-3 shadow-soft', hidden && 'opacity-40')}
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          // dragging needs a pointer; keyboard users move the card with the select below
          tabIndex={-1}
          aria-hidden="true"
          className="-ml-1.5 mt-0.5 grid h-9 w-7 shrink-0 cursor-grab touch-none place-items-center rounded text-muted-foreground hover:bg-foreground/5 hover:text-foreground active:cursor-grabbing md:h-7 md:w-5"
        >
          <GripVertical className="size-4" />
        </button>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      <label className="mt-2.5 flex items-center gap-2 border-t border-border pt-2 text-[0.6875rem] font-medium text-muted-foreground">
        <span className="shrink-0">Move to</span>
        <select
          value={current}
          onChange={(event) => onSelect(event.target.value)}
          aria-label={`Move ${item.title} to another column`}
          className="h-9 min-w-0 flex-1 rounded border border-input bg-card px-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 md:h-7"
        >
          {columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.label}
            </option>
          ))}
        </select>
      </label>
    </article>
  );
}
