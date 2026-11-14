'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { sanitizeRichText } from '@/lib/sanitize';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, slugify, type ActionResult } from '@/lib/utils';
import { optionalId, optionalText } from './shared';

const blogSchema = z
  .object({
    id: optionalId,
    title: z.string().trim().min(3, 'Enter a title').max(160),
    slug: z.string().trim().toLowerCase().max(80).default(''),
    locale: z.enum(['en', 'hi']),
    excerpt: optionalText(400),
    body: z.string().max(300_000).default(''),
    cover_image: optionalText(600),
    cover_alt: optionalText(300),
    author_name: optionalText(80),
    author_title: optionalText(80),
    // comma separated in the form
    tags: z
      .string()
      .default('')
      .transform((value) => [
        ...new Set(
          value
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean)
            .map((tag) => tag.slice(0, 40)),
        ),
      ])
      .pipe(z.array(z.string()).max(12, 'Use at most 12 tags')),
    status: z.enum(['draft', 'published']),
    // <input type="datetime-local"> value, entered in IST
    published_at: z
      .string()
      .trim()
      .default('')
      .refine(
        (value) => value === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value),
        'Enter a valid date and time',
      ),
    seo_title: optionalText(70),
    seo_description: optionalText(200),
  })
  .superRefine((value, ctx) => {
    if (value.cover_image && !value.cover_alt) {
      ctx.addIssue({ code: 'custom', path: ['cover_alt'], message: 'Describe the cover image (alt text)' });
    }
  });

/** Create or update a post. Body HTML is sanitised here, whatever the editor sent. */
export async function saveBlogPost(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const input = parseInput(blogSchema, formData);
    if (!input.ok) return input.error;
    const { id, published_at, ...post } = input.data;

    const slug = post.slug || slugify(post.title);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      return fail('Please check the highlighted fields.', {
        slug: ['Use lower-case English letters, numbers and hyphens (e.g. how-to-choose-gsm)'],
      });
    }

    const supabase = createAdminClient();
    let clash = supabase.from('blog_posts').select('id').eq('slug', slug).eq('locale', post.locale);
    if (id) clash = clash.neq('id', id);
    const { data: existing } = await clash.maybeSingle();
    if (existing) {
      return fail('Please check the highlighted fields.', {
        slug: ['Another post in this language already uses this slug'],
      });
    }

    // Scheduling = a future publish date; the public query only returns posts whose date has passed.
    const chosen = published_at ? new Date(`${published_at.slice(0, 16)}:00+05:30`).toISOString() : null;
    const publishedAt = chosen ?? (post.status === 'published' ? new Date().toISOString() : null);

    const row = { ...post, slug, body: sanitizeRichText(post.body), published_at: publishedAt };
    const { data, error } = id
      ? await supabase.from('blog_posts').update(row).eq('id', id).select('id').maybeSingle()
      : await supabase
          .from('blog_posts')
          .insert({ ...row, created_by: user.id })
          .select('id')
          .maybeSingle();
    if (error || !data) return fail('Could not save the post. Please try again.');

    await audit(user, id ? 'blog.update' : 'blog.create', {
      entityType: 'blog_post',
      entityId: data.id,
      summary: `${post.status === 'published' ? 'Published' : 'Saved draft'}: ${post.title} (${post.locale})`,
    });
    invalidate(CACHE_TAGS.blog);
    const scheduled = post.status === 'published' && new Date(publishedAt ?? 0).getTime() > Date.now();
    return ok(
      { id: data.id },
      scheduled ? 'Post scheduled' : post.status === 'published' ? 'Post published' : 'Draft saved',
    );
  });
}

export async function deleteBlogPost(id: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid post.');
    const supabase = createAdminClient();
    const { data: post } = await supabase.from('blog_posts').select('title').eq('id', id).maybeSingle();
    const { error } = await supabase.from('blog_posts').delete().eq('id', id);
    if (error) return fail('Could not delete the post.');
    await audit(user, 'blog.delete', {
      entityType: 'blog_post',
      entityId: id,
      summary: `Deleted post: ${post?.title ?? id}`,
    });
    invalidate(CACHE_TAGS.blog);
    return ok(undefined, 'Post deleted');
  });
}
