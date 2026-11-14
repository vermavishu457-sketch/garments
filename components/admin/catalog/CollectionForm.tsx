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
import { GripVertical, Plus, Save, Search, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { Panel } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { saveCollection, searchPickerProducts } from '@/lib/admin/catalog/taxonomy-actions';
import type { CollectionEditorData, PickerProduct } from '@/lib/admin/catalog/types';
import { cn, slugify } from '@/lib/utils';
import { ErrorList, TextAreaField, TextField, ToggleField, useSave } from './fields';
import { Thumb } from './Thumb';

export function CollectionForm({ initial }: { initial: CollectionEditorData }) {
  const [data, setData] = useState(initial);
  const [autoSlug, setAutoSlug] = useState(!initial.id);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickerProduct[] | null>(null);
  const [searching, startSearch] = useTransition();
  const { pending, errors, run } = useSave();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const set = <K extends keyof CollectionEditorData>(key: K, value: CollectionEditorData[K]) =>
    setData((current) => ({ ...current, [key]: value }));
  const error = (field: string) => errors[field]?.[0] ?? null;
  const chosen = new Set(data.products.map((product) => product.id));

  const search = () =>
    startSearch(async () => {
      const result = await searchPickerProducts(query).catch(() => null);
      if (result?.ok) setResults(result.data);
      else toast.error(result?.error ?? 'Search failed. Please try again.');
    });

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = data.products.findIndex((product) => product.id === active.id);
    const to = data.products.findIndex((product) => product.id === over.id);
    if (from !== -1 && to !== -1) set('products', arrayMove(data.products, from, to));
  };

  const save = () => {
    const { products, ...rest } = data;
    run(() => saveCollection({ ...rest, product_ids: products.map((product) => product.id) }), {
      redirectTo: (saved) => (initial.id ? null : `/admin/collections/${saved.id}`),
    });
  };

  return (
    <div className="space-y-6">
      <Panel title="Details">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            id="name_en"
            label="Name (English)"
            required
            value={data.name_en}
            onChange={(value) =>
              setData((current) => ({
                ...current,
                name_en: value,
                slug: autoSlug ? slugify(value) : current.slug,
              }))
            }
            error={error('name_en')}
            maxLength={120}
          />
          <TextField
            id="name_hi"
            label="Name (Hindi)"
            lang="hi"
            value={data.name_hi}
            onChange={(value) => set('name_hi', value)}
            error={error('name_hi')}
            maxLength={120}
          />
          <TextField
            id="slug"
            label="Slug"
            required
            value={data.slug}
            onChange={(value) => {
              setAutoSlug(false);
              set(
                'slug',
                value
                  .toLowerCase()
                  .replace(/\s+/g, '-')
                  .replace(/[^a-z0-9-]/g, ''),
              );
            }}
            error={error('slug')}
            maxLength={80}
          />
          <TextField
            id="sort_order"
            label="Sort order"
            type="number"
            inputMode="numeric"
            min={0}
            value={data.sort_order}
            onChange={(value) => set('sort_order', value)}
            error={error('sort_order')}
            hint="Lower numbers come first."
          />
          <TextAreaField
            id="description"
            label="Description"
            value={data.description}
            onChange={(value) => set('description', value)}
            error={error('description')}
            rows={3}
            maxLength={2000}
            className="md:col-span-2"
          />
          <MediaPicker
            kind="image"
            label="Cover image"
            value={data.image ? { url: data.image, alt: data.name_en } : null}
            onChange={(media) => set('image', media?.url ?? '')}
          />
          <ToggleField
            id="is_active"
            label="Active"
            description="Inactive collections are hidden from the site."
            checked={data.is_active}
            onChange={(checked) => set('is_active', checked)}
            className="self-start"
          />
        </div>
      </Panel>

      <Panel
        title={`Products in this collection (${data.products.length})`}
        description="Drag to set the order shown on the site."
      >
        <ErrorList errors={errors.product_ids} />
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            {data.products.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                No products yet. Search on the right and add them.
              </p>
            ) : (
              <DndContext
                id="collection-products"
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
              >
                <SortableContext
                  items={data.products.map((product) => product.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <ol className="space-y-2">
                    {data.products.map((product, index) => (
                      <Chosen
                        key={product.id}
                        product={product}
                        position={index + 1}
                        onRemove={() =>
                          set(
                            'products',
                            data.products.filter((item) => item.id !== product.id),
                          )
                        }
                      />
                    ))}
                  </ol>
                </SortableContext>
              </DndContext>
            )}
          </div>

          <div>
            <form
              role="search"
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                search();
              }}
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search products by name"
                  aria-label="Search products to add"
                  className="h-10 pl-9"
                />
              </div>
              <Button type="submit" variant="secondary" size="sm" className="h-10" loading={searching}>
                Search
              </Button>
            </form>
            <ul className="mt-3 space-y-2" aria-live="polite">
              {results === null ? (
                <li className="text-sm text-muted-foreground">
                  Search by name, or press Search with an empty box to list the most recently updated
                  products.
                </li>
              ) : results.length === 0 ? (
                <li className="text-sm text-muted-foreground">No products match.</li>
              ) : (
                results.map((product) => (
                  <li
                    key={product.id}
                    className="flex items-center gap-3 rounded-lg border border-border px-3 py-2"
                  >
                    <Thumb src={product.image} className="size-10" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{product.name_en}</p>
                      <p className="text-xs capitalize text-muted-foreground">{product.status}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={chosen.has(product.id)}
                      onClick={() => set('products', [...data.products, product])}
                    >
                      {chosen.has(product.id) ? (
                        'Added'
                      ) : (
                        <>
                          <Plus aria-hidden="true" />
                          Add
                        </>
                      )}
                    </Button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      </Panel>

      <div className="flex justify-end">
        <Button type="button" variant="brand" loading={pending} onClick={save}>
          <Save aria-hidden="true" />
          Save collection
        </Button>
      </div>
    </div>
  );
}

function Chosen({
  product,
  position,
  onRemove,
}: {
  product: PickerProduct;
  position: number;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: product.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex items-center gap-3 rounded-lg border border-border bg-card px-2 py-2',
        isDragging && 'relative z-10 shadow-lift',
      )}
    >
      <button
        type="button"
        className="grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 active:cursor-grabbing"
        aria-label={`Reorder ${product.name_en} (position ${position})`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      <Thumb src={product.image} className="size-10" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{product.name_en}</p>
        {product.status !== 'published' ? (
          <Badge variant="warning" className="mt-0.5 capitalize">
            {product.status} – not visible on the site
          </Badge>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onRemove}
        aria-label={`Remove ${product.name_en}`}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  );
}
