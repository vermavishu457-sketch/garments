'use client';

import { CornerDownRight, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ActionButton, ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import {
  deleteNavItem,
  reorderNavItems,
  resetMenu,
  saveNavItem,
  seedDefaultMenu,
  setNavItemActive,
} from '@/lib/admin/content/navigation-actions';
import type { NavMenu, SeedItem } from '@/lib/admin/content/nav-defaults';
import type { Tables } from '@/types/database';
import { useRun, useSyncedState } from './hooks';
import { SortableList } from './SortableList';

type Row = Tables<'navigation'>;
type Editing = { item: Row | null; parentId: string | null };

/** How each menu is used on the site, so the editor's wording matches what people see. */
const MENU_COPY: Record<NavMenu, { top: string; child: string | null; help: string }> = {
  header: {
    top: 'Menu link',
    child: 'Dropdown link',
    help: 'Top-level links appear in the header bar. Sub-items open as a dropdown panel on desktop, with their description underneath.',
  },
  footer: {
    top: 'Column',
    child: 'Link',
    help: 'Each top-level item is a column heading in the footer; its sub-items are the links in that column.',
  },
  mobile: {
    top: 'Menu link',
    child: 'Sub-link',
    help: 'The phone menu drawer. Leave this menu on the default to reuse the header menu.',
  },
  legal: {
    top: 'Link',
    child: null,
    help: 'Small links in the bottom bar of the footer (terms, privacy …).',
  },
};

export function NavigationEditor({
  menu,
  rows: serverRows,
  defaults,
}: {
  menu: NavMenu;
  rows: Row[];
  /** the built-in menu shown while the table has no rows for this menu */
  defaults: SeedItem[];
}) {
  const [rows, setRows] = useSyncedState(serverRows);
  const [editing, setEditing] = useState<Editing | null>(null);
  const { run } = useRun();
  const copy = MENU_COPY[menu];
  const bySort = (a: Row, b: Row) => a.sort_order - b.sort_order;
  const top = rows.filter((row) => row.parent_id === null).sort(bySort);
  const childrenOf = (id: string) => rows.filter((row) => row.parent_id === id).sort(bySort);

  function reorder(next: Row[]) {
    const order = new Map(next.map((row, index) => [row.id, index]));
    setRows(rows.map((row) => (order.has(row.id) ? { ...row, sort_order: order.get(row.id)! } : row)));
    run(() => reorderNavItems(next.map((row) => row.id)), { quiet: true });
  }

  function renderRow(row: Row, handle: ReactNode, isChild: boolean) {
    return (
      <div className="flex items-center gap-2 px-2 py-2">
        {handle}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {row.label_en}
            {row.label_hi ? (
              <span className="ml-2 font-normal text-muted-foreground" lang="hi">
                {row.label_hi}
              </span>
            ) : (
              <Badge variant="warning" className="ml-2">
                No Hindi label
              </Badge>
            )}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {menu === 'footer' && !isChild ? 'Column heading' : <span className="font-mono">{row.href}</span>}
            {row.description_en ? ` · ${row.description_en}` : ''}
          </p>
        </div>
        <Switch
          checked={row.is_active}
          onCheckedChange={(checked) => {
            setRows(rows.map((item) => (item.id === row.id ? { ...item, is_active: checked } : item)));
            run(() => setNavItemActive(row.id, checked));
          }}
          aria-label={`Show “${row.label_en}” in the menu`}
        />
        {!isChild && copy.child ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="hidden sm:inline-flex"
            onClick={() => setEditing({ item: null, parentId: row.id })}
          >
            <Plus aria-hidden="true" />
            {copy.child}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit “${row.label_en}”`}
          onClick={() => setEditing({ item: row, parentId: row.parent_id })}
        >
          <Pencil aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-destructive hover:bg-red-50"
          aria-label={`Delete “${row.label_en}”`}
          onClick={() => {
            const kids = childrenOf(row.id).length;
            const message = kids
              ? `Delete “${row.label_en}” and its ${kids} sub-item${kids === 1 ? '' : 's'}?`
              : `Delete “${row.label_en}”?`;
            if (window.confirm(message)) run(() => deleteNavItem(row.id));
          }}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">{copy.help}</p>

      {rows.length === 0 ? (
        <>
          <Alert tone="info" title="This menu is using the built-in default">
            Copy the default into the editor to change it, or add your own first item to start from scratch.
            As soon as this menu has at least one item here, the site shows only the items listed here.
          </Alert>
          <div className="flex flex-wrap gap-2">
            <ActionButton action={() => seedDefaultMenu(menu)} variant="brand" size="sm">
              Start from the default menu
            </ActionButton>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing({ item: null, parentId: null })}
            >
              <Plus aria-hidden="true" />
              Add an item
            </Button>
          </div>
          <div className="rounded-xl border border-dashed border-border bg-card/60 p-5">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Current default (read-only)
            </p>
            <ul className="space-y-2 text-sm">
              {defaults.map((item, index) => (
                <li key={index}>
                  <DefaultLine item={item} showHref={!(menu === 'footer')} />
                  {item.children.length > 0 ? (
                    <ul className="ml-5 mt-1.5 space-y-1 border-l border-border pl-4">
                      {item.children.map((child, childIndex) => (
                        <li key={childIndex}>
                          <DefaultLine item={child} showHref />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" onClick={() => setEditing({ item: null, parentId: null })}>
              <Plus aria-hidden="true" />
              Add {copy.top.toLowerCase()}
            </Button>
            <ActionButton
              action={() => resetMenu(menu)}
              confirm={`Reset the ${menu} menu to the built-in default?\n\nAll ${rows.length} items you edited here will be deleted. This cannot be undone.`}
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-red-50"
            >
              <RotateCcw aria-hidden="true" />
              Reset to default
            </ActionButton>
          </div>
          <SortableList
            items={top}
            onReorder={reorder}
            className="space-y-3"
            itemClassName="rounded-xl border border-border bg-card shadow-soft"
            renderItem={(row, handle) => {
              const kids = childrenOf(row.id);
              return (
                <>
                  {renderRow(row, handle, false)}
                  {kids.length > 0 ? (
                    <div className="border-t border-border bg-paper-200/40 py-1 pl-6 pr-0">
                      <SortableList
                        items={kids}
                        onReorder={reorder}
                        className="divide-y divide-border/70"
                        itemClassName="bg-transparent"
                        renderItem={(child, childHandle) => (
                          <div className="flex items-center">
                            <CornerDownRight
                              className="size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">{renderRow(child, childHandle, true)}</div>
                          </div>
                        )}
                      />
                    </div>
                  ) : null}
                  {copy.child ? (
                    <div className="border-t border-border px-3 py-1.5 sm:hidden">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditing({ item: null, parentId: row.id })}
                      >
                        <Plus aria-hidden="true" />
                        Add {copy.child.toLowerCase()}
                      </Button>
                    </div>
                  ) : null}
                </>
              );
            }}
          />
        </>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.item ? 'Edit menu item' : 'Add menu item'}</DialogTitle>
            <DialogDescription>
              Links to pages on this site start with / and need no language prefix: Hindi visitors stay on /hi
              automatically.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <ItemForm
              key={editing.item?.id ?? `new-${editing.parentId ?? 'top'}`}
              menu={menu}
              editing={editing}
              parents={top.filter((row) => row.id !== editing.item?.id)}
              hasChildren={editing.item ? childrenOf(editing.item.id).length > 0 : false}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DefaultLine({ item, showHref }: { item: SeedItem; showHref: boolean }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-medium">{item.label_en}</span>
      {item.label_hi ? (
        <span className="text-muted-foreground" lang="hi">
          {item.label_hi}
        </span>
      ) : null}
      {showHref ? <span className="font-mono text-xs text-muted-foreground">{item.href}</span> : null}
    </p>
  );
}

function ItemForm({
  menu,
  editing,
  parents,
  hasChildren,
  onDone,
}: {
  menu: NavMenu;
  editing: Editing;
  parents: Row[];
  hasChildren: boolean;
  onDone: () => void;
}) {
  const { item } = editing;
  const [parentId, setParentId] = useState(editing.parentId ?? '');
  const nestable = menu !== 'legal' && !hasChildren;
  // a footer column is only a heading: it has no link of its own
  const isFooterColumn = menu === 'footer' && parentId === '';
  const showDescriptions = (menu === 'header' || menu === 'mobile') && parentId !== '';

  return (
    <ActionForm action={saveNavItem} onSuccess={onDone} className="space-y-5">
      <input type="hidden" name="id" value={item?.id ?? ''} />
      <input type="hidden" name="menu" value={menu} />
      <FormError />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="nav-label-en" label="Label (English)" required>
          <Input id="nav-label-en" name="label_en" defaultValue={item?.label_en ?? ''} maxLength={60} />
          <FieldError name="label_en" />
        </Field>
        <Field
          id="nav-label-hi"
          label="Label (Hindi)"
          hint="Empty = the English label is shown on Hindi pages."
        >
          <Input
            id="nav-label-hi"
            name="label_hi"
            lang="hi"
            defaultValue={item?.label_hi ?? ''}
            maxLength={60}
          />
          <FieldError name="label_hi" />
        </Field>
      </div>

      {isFooterColumn ? (
        <input type="hidden" name="href" value={item?.href || '#'} />
      ) : (
        <Field id="nav-href" label="Link" required hint="e.g. /bulk-order, /products/t-shirts or https://…">
          <Input
            id="nav-href"
            name="href"
            defaultValue={item?.href && item.href !== '#' ? item.href : ''}
            placeholder="/page"
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
          />
          <FieldError name="href" />
        </Field>
      )}

      {nestable ? (
        <Field
          id="nav-parent"
          label="Placed under"
          hint={menu === 'footer' ? 'Links must sit inside a column.' : 'Menus nest one level only.'}
        >
          <NativeSelect
            id="nav-parent"
            name="parent_id"
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            <option value="">{menu === 'footer' ? 'New column (top level)' : 'Top level'}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.label_en}
              </option>
            ))}
          </NativeSelect>
          <FieldError name="parent_id" />
        </Field>
      ) : (
        <input type="hidden" name="parent_id" value="" />
      )}

      {showDescriptions ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="nav-desc-en"
            label="Description (English)"
            hint="One short line under the link in the dropdown."
          >
            <Input
              id="nav-desc-en"
              name="description_en"
              defaultValue={item?.description_en ?? ''}
              maxLength={160}
            />
            <FieldError name="description_en" />
          </Field>
          <Field id="nav-desc-hi" label="Description (Hindi)">
            <Input
              id="nav-desc-hi"
              name="description_hi"
              lang="hi"
              defaultValue={item?.description_hi ?? ''}
              maxLength={160}
            />
            <FieldError name="description_hi" />
          </Field>
        </div>
      ) : (
        <>
          <input type="hidden" name="description_en" value={item?.description_en ?? ''} />
          <input type="hidden" name="description_hi" value={item?.description_hi ?? ''} />
        </>
      )}

      <label className="flex items-center gap-2.5 text-sm font-medium">
        <input
          type="checkbox"
          name="is_active"
          defaultChecked={item?.is_active ?? true}
          className="size-5 accent-[rgb(var(--ink-900))]"
        />
        Show in the menu
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand">Save item</SubmitButton>
      </div>
    </ActionForm>
  );
}
