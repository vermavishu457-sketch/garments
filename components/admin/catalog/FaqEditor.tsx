'use client';

import { ArrowDown, ArrowUp, Plus, Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Input, Textarea } from '@/components/ui/input';
import { uid } from '@/lib/utils';
import type { EditorFaq } from '@/lib/admin/catalog/types';
import { ErrorList } from './fields';

/**
 * FAQ rows for one product or category (faqs.scope + ref_id). English is required;
 * the Hindi side falls back to English on the site when left blank.
 */
export function FaqEditor({
  faqs,
  onChange,
  errors,
  subject,
}: {
  faqs: EditorFaq[];
  onChange: (faqs: EditorFaq[]) => void;
  errors?: string[];
  subject: 'product' | 'category';
}) {
  const update = (key: string, patch: Partial<EditorFaq>) =>
    onChange(faqs.map((faq) => (faq.key === key ? { ...faq, ...patch } : faq)));
  const move = (index: number, by: -1 | 1) => {
    const next = [...faqs];
    const [row] = next.splice(index, 1);
    if (row) next.splice(index + by, 0, row);
    onChange(next);
  };
  const add = () =>
    onChange([
      ...faqs,
      {
        key: uid('faq'),
        id: null,
        question_en: '',
        question_hi: '',
        answer_en: '',
        answer_hi: '',
        is_active: true,
      },
    ]);

  return (
    <div className="space-y-4">
      <ErrorList errors={errors} />
      {faqs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          No FAQs yet. Add the questions buyers really ask about this {subject} – they are shown on the page
          and marked up for search engines.
        </p>
      ) : null}
      {faqs.map((faq, index) => (
        <fieldset key={faq.key} className="rounded-lg border border-border p-4">
          <legend className="sr-only">FAQ {index + 1}</legend>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              FAQ {index + 1}
            </p>
            <div className="flex items-center gap-1">
              <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  checked={faq.is_active}
                  onCheckedChange={(checked) => update(faq.key, { is_active: checked })}
                  aria-label={`Show FAQ ${index + 1} on the site`}
                />
                Visible
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                aria-label={`Move FAQ ${index + 1} up`}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === faqs.length - 1}
                onClick={() => move(index, 1)}
                aria-label={`Move FAQ ${index + 1} down`}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  if (!faq.question_en || window.confirm('Remove this FAQ?'))
                    onChange(faqs.filter((f) => f.key !== faq.key));
                }}
                aria-label={`Remove FAQ ${index + 1}`}
              >
                <Trash aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <Input
                value={faq.question_en}
                onChange={(event) => update(faq.key, { question_en: event.target.value })}
                placeholder="Question (English)"
                aria-label={`FAQ ${index + 1} question in English`}
                maxLength={300}
              />
              <Textarea
                value={faq.answer_en}
                onChange={(event) => update(faq.key, { answer_en: event.target.value })}
                placeholder="Answer (English)"
                aria-label={`FAQ ${index + 1} answer in English`}
                rows={3}
                className="min-h-0"
              />
            </div>
            <div className="space-y-2" lang="hi">
              <Input
                value={faq.question_hi}
                onChange={(event) => update(faq.key, { question_hi: event.target.value })}
                placeholder="प्रश्न (Hindi – optional)"
                aria-label={`FAQ ${index + 1} question in Hindi`}
                maxLength={300}
              />
              <Textarea
                value={faq.answer_hi}
                onChange={(event) => update(faq.key, { answer_hi: event.target.value })}
                placeholder="उत्तर (Hindi – optional)"
                aria-label={`FAQ ${index + 1} answer in Hindi`}
                rows={3}
                className="min-h-0"
              />
            </div>
          </div>
        </fieldset>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={add} disabled={faqs.length >= 30}>
        <Plus aria-hidden="true" />
        Add FAQ
      </Button>
    </div>
  );
}

/** Editor rows → action payload. */
export function faqPayload(faqs: EditorFaq[]) {
  return faqs.map(({ key: _key, ...faq }) => faq);
}
