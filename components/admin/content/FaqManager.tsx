'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { deleteFaq, reorderFaqs, saveFaq, setFaqActive } from '@/lib/admin/content/faq-actions';
import { FAQ_SCOPES, type FaqScope } from '@/lib/admin/content/faq-scopes';
import { useRun, useSyncedState } from './hooks';
import { SortableList } from './SortableList';

export type FaqRow = {
  id: string;
  scope: string;
  question_en: string;
  question_hi: string | null;
  answer_en: string;
  answer_hi: string | null;
  sort_order: number;
  is_active: boolean;
  is_demo: boolean;
};

type Editing = { scope: FaqScope; faq: FaqRow | null };

export function FaqManager({ faqs }: { faqs: FaqRow[] }) {
  const [rows, setRows] = useSyncedState(faqs);
  const [editing, setEditing] = useState<Editing | null>(null);
  const { run } = useRun();

  const inScope = (scope: string) =>
    rows.filter((row) => row.scope === scope).sort((a, b) => a.sort_order - b.sort_order);

  function reorder(scope: string, next: FaqRow[]) {
    const order = new Map(next.map((row, index) => [row.id, index]));
    setRows(
      rows.map((row) =>
        row.scope === scope ? { ...row, sort_order: order.get(row.id) ?? row.sort_order } : row,
      ),
    );
    run(() => reorderFaqs(next.map((row) => row.id)), { quiet: true });
  }

  function toggle(row: FaqRow, active: boolean) {
    setRows(rows.map((item) => (item.id === row.id ? { ...item, is_active: active } : item)));
    run(() => setFaqActive(row.id, active));
  }

  return (
    <>
      <Tabs defaultValue="global">
        <TabsList>
          {FAQ_SCOPES.map((scope) => (
            <TabsTrigger key={scope.value} value={scope.value}>
              {scope.label}
              <span className="rounded-full bg-foreground/10 px-1.5 text-[0.6875rem] tabular-nums">
                {inScope(scope.value).length}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        {FAQ_SCOPES.map((scope) => {
          const list = inScope(scope.value);
          return (
            <TabsContent key={scope.value} value={scope.value}>
              <div className="rounded-xl border border-border bg-card shadow-soft">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div>
                    <h2 className="font-sans text-[0.9375rem] font-semibold">{scope.label}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {scope.hint ? `${scope.hint}. ` : ''}Drag to reorder. Hidden questions stay here but are
                      not shown on the site.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setEditing({ scope: scope.value, faq: null })}
                  >
                    <Plus aria-hidden="true" />
                    Add question
                  </Button>
                </header>
                {list.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-muted-foreground">
                    No questions in this group yet. A FAQ section that uses this group stays hidden until you
                    add one.
                  </p>
                ) : (
                  <SortableList
                    items={list}
                    onReorder={(next) => reorder(scope.value, next)}
                    className="divide-y divide-border"
                    itemClassName="bg-card"
                    renderItem={(row, handle) => (
                      <div className="flex items-start gap-2 px-3 py-3">
                        {handle}
                        <div className="min-w-0 flex-1 py-1.5">
                          <p className="font-medium leading-snug">{row.question_en}</p>
                          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{row.answer_en}</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {row.question_hi && row.answer_hi ? (
                              <Badge variant="neutral">हिन्दी ✓</Badge>
                            ) : (
                              <Badge variant="warning">Hindi missing: English is shown</Badge>
                            )}
                            {row.is_demo ? <Badge variant="warning">Demo: review before launch</Badge> : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 py-1">
                          <Switch
                            checked={row.is_active}
                            onCheckedChange={(checked) => toggle(row, checked)}
                            aria-label={`Show “${row.question_en}” on the site`}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Edit “${row.question_en}”`}
                            onClick={() => setEditing({ scope: scope.value, faq: row })}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-destructive hover:bg-red-50"
                            aria-label={`Delete “${row.question_en}”`}
                            onClick={() => {
                              if (window.confirm(`Delete this question?\n\n${row.question_en}`)) {
                                run(() => deleteFaq(row.id));
                              }
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    )}
                  />
                )}
              </div>
            </TabsContent>
          );
        })}
      </Tabs>

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing?.faq ? 'Edit question' : 'Add question'}</DialogTitle>
            <DialogDescription>
              Answers are plain text; line breaks are kept. Add the Hindi version once you have a reviewed
              translation. Until then, Hindi pages show the English text.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <ActionForm
              key={editing.faq?.id ?? `new-${editing.scope}`}
              action={saveFaq}
              onSuccess={() => setEditing(null)}
              className="space-y-5"
            >
              <input type="hidden" name="id" value={editing.faq?.id ?? ''} />
              <FormError />
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <Field id="faq-scope" label="Group">
                  <NativeSelect
                    id="faq-scope"
                    name="scope"
                    defaultValue={editing.faq?.scope ?? editing.scope}
                  >
                    {FAQ_SCOPES.map((scope) => (
                      <option key={scope.value} value={scope.value}>
                        {scope.label}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id="faq-order" label="Position" hint="0 = first">
                  <Input
                    id="faq-order"
                    name="sort_order"
                    type="number"
                    min={0}
                    defaultValue={editing.faq?.sort_order ?? ''}
                    placeholder="Last"
                  />
                  <FieldError name="sort_order" />
                </Field>
              </div>
              <div className="grid gap-5 md:grid-cols-2">
                <div className="space-y-4">
                  <Field id="faq-q-en" label="Question (English)" required>
                    <Input
                      id="faq-q-en"
                      name="question_en"
                      defaultValue={editing.faq?.question_en ?? ''}
                      maxLength={300}
                    />
                    <FieldError name="question_en" />
                  </Field>
                  <Field id="faq-a-en" label="Answer (English)" required>
                    <Textarea
                      id="faq-a-en"
                      name="answer_en"
                      defaultValue={editing.faq?.answer_en ?? ''}
                      rows={7}
                      maxLength={3000}
                    />
                    <FieldError name="answer_en" />
                  </Field>
                </div>
                <div className="space-y-4">
                  <Field id="faq-q-hi" label="Question (Hindi)">
                    <Input
                      id="faq-q-hi"
                      name="question_hi"
                      lang="hi"
                      defaultValue={editing.faq?.question_hi ?? ''}
                      maxLength={300}
                    />
                    <FieldError name="question_hi" />
                  </Field>
                  <Field id="faq-a-hi" label="Answer (Hindi)">
                    <Textarea
                      id="faq-a-hi"
                      name="answer_hi"
                      lang="hi"
                      defaultValue={editing.faq?.answer_hi ?? ''}
                      rows={7}
                      maxLength={3000}
                    />
                    <FieldError name="answer_hi" />
                  </Field>
                </div>
              </div>
              <label className="flex items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked={editing.faq?.is_active ?? true}
                  className="size-5 accent-[rgb(var(--ink-900))]"
                />
                Show on the site
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton variant="brand">Save question</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
