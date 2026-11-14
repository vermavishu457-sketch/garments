'use client';

import { Save } from 'lucide-react';
import { useState } from 'react';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { Panel } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { saveCategory } from '@/lib/admin/catalog/taxonomy-actions';
import type { CategoryEditorData, CategoryOption } from '@/lib/admin/catalog/types';
import { slugify } from '@/lib/utils';
import { FaqEditor, faqPayload } from './FaqEditor';
import { SelectField, TextAreaField, TextField, ToggleField, useSave } from './fields';
import { SnippetPreview } from './SnippetPreview';

export function CategoryForm({
  initial,
  categories,
  siteUrl,
  brandName,
}: {
  initial: CategoryEditorData;
  categories: CategoryOption[];
  siteUrl: string;
  brandName: string;
}) {
  const [data, setData] = useState(initial);
  const [autoSlug, setAutoSlug] = useState(!initial.id);
  const { pending, errors, run } = useSave();
  const set = <K extends keyof CategoryEditorData>(key: K, value: CategoryEditorData[K]) =>
    setData((current) => ({ ...current, [key]: value }));
  const error = (field: string) => errors[field]?.[0] ?? null;

  // a category cannot be moved under itself or its own descendants (the server checks again)
  const blocked = new Set<string>(initial.id ? [initial.id] : []);
  for (const option of categories)
    if (option.parent_id && blocked.has(option.parent_id)) blocked.add(option.id);
  const parents = categories.filter((option) => !blocked.has(option.id));

  const save = () =>
    run(() => saveCategory({ ...data, faqs: faqPayload(data.faqs) }), {
      redirectTo: (saved) => (initial.id ? null : `/admin/categories/${saved.id}`),
    });

  return (
    <div className="space-y-6">
      <Panel title="Name & placement">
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
            label="URL slug"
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
            hint={
              initial.id && initial.slug !== data.slug
                ? 'Changing the slug changes this category’s URL and the URL of every product in it. Add redirects.'
                : `/products/${data.slug || 'category-slug'}`
            }
            maxLength={80}
          />
          <SelectField
            id="parent_id"
            label="Parent category"
            value={data.parent_id}
            onChange={(value) => set('parent_id', value)}
            error={error('parent_id')}
          >
            <option value="">None (top level)</option>
            {parents.map((option) => (
              <option key={option.id} value={option.id}>
                {'— '.repeat(option.depth)}
                {option.name}
              </option>
            ))}
          </SelectField>
          <TextField
            id="sort_order"
            label="Sort order"
            type="number"
            inputMode="numeric"
            min={0}
            value={data.sort_order}
            onChange={(value) => set('sort_order', value)}
            error={error('sort_order')}
            hint="Lower numbers come first. You can also drag categories in the list."
          />
          <ToggleField
            id="is_active"
            label="Active"
            description="Inactive categories are hidden from the menu and the catalog."
            checked={data.is_active}
            onChange={(checked) => set('is_active', checked)}
          />
        </div>
      </Panel>

      <Panel title="Content" description="Shown at the top of the category page.">
        <div className="grid gap-4 md:grid-cols-2">
          <TextAreaField
            id="summary_en"
            label="Answer-first summary (English)"
            value={data.summary_en}
            onChange={(value) => set('summary_en', value)}
            error={error('summary_en')}
            hint="2–3 factual sentences: what you make, fabrics, MOQ, lead time. Search engines and AI assistants quote this."
            rows={4}
            maxLength={1200}
          />
          <TextAreaField
            id="summary_hi"
            label="Answer-first summary (Hindi)"
            lang="hi"
            value={data.summary_hi}
            onChange={(value) => set('summary_hi', value)}
            error={error('summary_hi')}
            rows={4}
            maxLength={1200}
          />
          <TextAreaField
            id="description"
            label="Description (English)"
            value={data.description}
            onChange={(value) => set('description', value)}
            error={error('description')}
            rows={5}
            maxLength={4000}
          />
          <TextAreaField
            id="description_hi"
            label="Description (Hindi)"
            lang="hi"
            value={data.description_hi}
            onChange={(value) => set('description_hi', value)}
            error={error('description_hi')}
            rows={5}
            maxLength={4000}
          />
        </div>
        <div className="mt-4 md:max-w-md">
          <MediaPicker
            kind="image"
            label="Category image"
            value={data.image ? { url: data.image, alt: data.name_en } : null}
            onChange={(media) => set('image', media?.url ?? '')}
          />
        </div>
      </Panel>

      <Panel
        title="Defaults for new products"
        description="Suggested when a product is added to this category. Each product can override them."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            id="default_moq"
            label="Default MOQ (pieces)"
            type="number"
            inputMode="numeric"
            min={1}
            value={data.default_moq}
            onChange={(value) => set('default_moq', value)}
            error={error('default_moq')}
          />
          <TextField
            id="default_lead_time_days"
            label="Default lead time (days)"
            type="number"
            inputMode="numeric"
            min={0}
            value={data.default_lead_time_days}
            onChange={(value) => set('default_lead_time_days', value)}
            error={error('default_lead_time_days')}
          />
        </div>
      </Panel>

      <Panel title="SEO">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <TextField
              id="seo_title"
              label="SEO title"
              value={data.seo_title}
              onChange={(value) => set('seo_title', value)}
              error={error('seo_title')}
              hint="Blank = category name."
              max={60}
              maxLength={140}
            />
            <TextAreaField
              id="seo_description"
              label="SEO description"
              value={data.seo_description}
              onChange={(value) => set('seo_description', value)}
              error={error('seo_description')}
              hint="Blank = the summary."
              max={160}
              maxLength={320}
            />
          </div>
          <SnippetPreview
            title={data.seo_title || (data.name_en ? `${data.name_en} | ${brandName}` : '')}
            description={data.seo_description || data.summary_en || data.description}
            url={`${siteUrl}/products/${data.slug || 'category-slug'}`}
          />
        </div>
      </Panel>

      <Panel title="Category FAQs" description="Shown on the category page, in English and Hindi.">
        <FaqEditor
          faqs={data.faqs}
          onChange={(faqs) => set('faqs', faqs)}
          errors={errors.faqs}
          subject="category"
        />
      </Panel>

      <div className="flex justify-end">
        <Button type="button" variant="brand" loading={pending} onClick={save}>
          <Save aria-hidden="true" />
          Save category
        </Button>
      </div>
    </div>
  );
}
