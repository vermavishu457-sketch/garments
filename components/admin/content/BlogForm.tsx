'use client';

import { ExternalLink, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MediaPicker, type PickedMedia } from '@/components/admin/media/MediaPicker';
import { RichTextEditor } from '@/components/admin/RichTextEditor';
import { Panel } from '@/components/admin/ui';
import { ActionButton, ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { deleteBlogPost, saveBlogPost } from '@/lib/admin/content/blog-actions';
import { slugify, stripHtml, truncate } from '@/lib/utils';
import { SnippetPreview } from './SnippetPreview';

export type BlogFormPost = {
  id: string;
  title: string;
  slug: string;
  locale: 'en' | 'hi';
  excerpt: string;
  body: string;
  coverImage: string;
  coverAlt: string;
  authorName: string;
  authorTitle: string;
  tags: string;
  status: 'draft' | 'published';
  /** yyyy-MM-ddTHH:mm in IST (for <input type="datetime-local">) */
  publishedAtLocal: string;
  seoTitle: string;
  seoDescription: string;
};

export function BlogForm({
  post,
  siteUrl,
  titleTemplate,
  nowLocal,
}: {
  post: BlogFormPost;
  siteUrl: string;
  /** current IST time as yyyy-MM-ddTHH:mm, from the server (keeps render pure) */
  nowLocal: string;
  /** e.g. "%s | Brand" */
  titleTemplate: string;
}) {
  const router = useRouter();
  const isNew = post.id === '';
  const [title, setTitle] = useState(post.title);
  const [slug, setSlug] = useState(post.slug);
  // a new post's slug follows the title until the editor types their own
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [locale, setLocale] = useState(post.locale);
  const [excerpt, setExcerpt] = useState(post.excerpt);
  const [body, setBody] = useState(post.body);
  const [cover, setCover] = useState<PickedMedia | null>(
    post.coverImage ? { url: post.coverImage, alt: post.coverAlt } : null,
  );
  const [status, setStatus] = useState(post.status);
  const [publishedAt, setPublishedAt] = useState(post.publishedAtLocal);
  const [seoTitle, setSeoTitle] = useState(post.seoTitle);
  const [seoDescription, setSeoDescription] = useState(post.seoDescription);

  const effectiveSlug = slugTouched ? slug : slugify(title);
  const path = `${locale === 'hi' ? '/hi' : ''}/blog/${effectiveSlug || 'post-slug'}`;
  // both are IST "yyyy-MM-ddTHH:mm" strings, which sort chronologically as text
  const scheduled = status === 'published' && publishedAt !== '' && publishedAt.slice(0, 16) > nowLocal;
  const lang = locale === 'hi' ? 'hi' : undefined;

  return (
    <ActionForm
      action={saveBlogPost}
      redirectTo={isNew ? (data: { id: string }) => `/admin/blog/${data.id}` : undefined}
      className="grid gap-6 lg:grid-cols-[1fr_22rem]"
    >
      <input type="hidden" name="id" value={post.id} />
      <div className="min-w-0 space-y-6">
        <Panel>
          <div className="space-y-5">
            <FormError />
            <Field id="title" label="Title" required>
              <Input
                id="title"
                name="title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                lang={lang}
                maxLength={160}
                className="h-12 text-lg md:text-lg"
              />
              <FieldError name="title" />
            </Field>
            <Field
              id="slug"
              label="Slug"
              required
              hint={
                <>
                  Address of the post: <span className="font-mono">{path}</span>. Use English letters even for
                  Hindi posts.
                </>
              }
            >
              <Input
                id="slug"
                name="slug"
                value={effectiveSlug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
                }}
                maxLength={80}
                className="font-mono"
                autoComplete="off"
                spellCheck={false}
              />
              <FieldError name="slug" />
            </Field>
            <Field
              id="excerpt"
              label="Excerpt"
              hint="One or two sentences shown on the blog list and as the default search description."
            >
              <Textarea
                id="excerpt"
                name="excerpt"
                value={excerpt}
                onChange={(event) => setExcerpt(event.target.value)}
                lang={lang}
                maxLength={400}
                rows={3}
                className="min-h-[84px]"
              />
              <FieldError name="excerpt" />
            </Field>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Body</p>
              <RichTextEditor
                name="body"
                value={body}
                onChange={setBody}
                placeholder="Write the article…"
                minHeight={380}
              />
              <FieldError name="body" />
            </div>
          </div>
        </Panel>

        <Panel title="Search engine listing" description="Leave empty to use the title and excerpt.">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <Field id="seo_title" label="SEO title">
                <Input
                  id="seo_title"
                  name="seo_title"
                  value={seoTitle}
                  onChange={(event) => setSeoTitle(event.target.value)}
                  lang={lang}
                  maxLength={70}
                />
                <FieldError name="seo_title" />
              </Field>
              <Field id="seo_description" label="SEO description">
                <Textarea
                  id="seo_description"
                  name="seo_description"
                  value={seoDescription}
                  onChange={(event) => setSeoDescription(event.target.value)}
                  lang={lang}
                  maxLength={200}
                  rows={3}
                  className="min-h-[84px]"
                />
                <FieldError name="seo_description" />
              </Field>
            </div>
            <SnippetPreview
              title={titleTemplate.replace('%s', seoTitle || title || 'Post title')}
              description={seoDescription || excerpt || truncate(stripHtml(body), 160)}
              url={`${siteUrl}${path}`}
            />
          </div>
        </Panel>
      </div>

      <div className="space-y-6">
        <Panel title="Publish">
          <div className="space-y-4">
            <Field id="status" label="Status">
              <NativeSelect
                id="status"
                name="status"
                value={status}
                onChange={(event) => setStatus(event.target.value === 'published' ? 'published' : 'draft')}
              >
                <option value="draft">Draft (not visible)</option>
                <option value="published">Published</option>
              </NativeSelect>
            </Field>
            <Field
              id="published_at"
              label="Publish date (IST)"
              hint={
                scheduled
                  ? 'Scheduled: the post appears on the site within about 15 minutes of this time.'
                  : 'Empty = now. Pick a future time to schedule the post.'
              }
            >
              <Input
                id="published_at"
                name="published_at"
                type="datetime-local"
                value={publishedAt}
                onChange={(event) => setPublishedAt(event.target.value)}
              />
              <FieldError name="published_at" />
            </Field>
            <Field
              id="locale"
              label="Language"
              hint="Write Hindi posts as separate posts; they appear on /hi/blog."
            >
              <NativeSelect
                id="locale"
                name="locale"
                value={locale}
                onChange={(event) => setLocale(event.target.value === 'hi' ? 'hi' : 'en')}
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </NativeSelect>
            </Field>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <SubmitButton variant="brand">
                {scheduled
                  ? 'Schedule'
                  : status === 'published'
                    ? isNew
                      ? 'Publish'
                      : 'Update'
                    : 'Save draft'}
              </SubmitButton>
              {!isNew && post.status === 'published' ? (
                <Link
                  href={path}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
                >
                  View
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </div>
        </Panel>

        <Panel title="Cover image">
          <div className="space-y-2">
            <MediaPicker value={cover} onChange={setCover} />
            <input type="hidden" name="cover_image" value={cover?.url ?? ''} />
            <input type="hidden" name="cover_alt" value={cover?.alt ?? ''} />
            <FieldError name="cover_alt" />
          </div>
        </Panel>

        <Panel title="Author & tags">
          <div className="space-y-4">
            <Field id="author_name" label="Author name">
              <Input id="author_name" name="author_name" defaultValue={post.authorName} maxLength={80} />
              <FieldError name="author_name" />
            </Field>
            <Field
              id="author_title"
              label="Author title"
              hint="e.g. Production head. Use a real person and role."
            >
              <Input id="author_title" name="author_title" defaultValue={post.authorTitle} maxLength={80} />
              <FieldError name="author_title" />
            </Field>
            <Field id="tags" label="Tags" hint="Comma separated, e.g. fabric guide, GSM, uniforms">
              <Input id="tags" name="tags" defaultValue={post.tags} />
              <FieldError name="tags" />
            </Field>
          </div>
        </Panel>

        {!isNew ? (
          <ActionButton
            action={() => deleteBlogPost(post.id)}
            confirm={`Delete “${post.title}” permanently? This cannot be undone.`}
            onSuccess={() => router.push('/admin/blog')}
            refresh={false}
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-red-50"
          >
            <Trash2 aria-hidden="true" />
            Delete post
          </ActionButton>
        ) : null}
      </div>
    </ActionForm>
  );
}
