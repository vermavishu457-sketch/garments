import { getTranslations } from 'next-intl/server';
import { getBlogPosts } from '@/lib/data/content';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import type { BlockProps } from '../types';
import { PostCard } from './PostCard';
import type { BlogListProps } from './schema';

export async function BlogList({ block, props, ctx }: BlockProps<BlogListProps>) {
  const posts = await getBlogPosts(ctx.locale, props.limit);
  // No published posts → nothing on the live site (an empty "Blog" heading helps nobody).
  if (posts.length === 0) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">
        Blog list: hidden on the live site until a post is published in Admin → Content → Blog.
      </div>
    ) : null;
  }
  const t = await getTranslations('forms.blog');
  return (
    <div className="container">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} />
      </div>
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        as="ul"
        className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3"
      >
        {posts.map((post, i) => (
          <li key={post.id}>
            <PostCard
              post={post}
              locale={ctx.locale}
              readLabel={t('read')}
              priority={ctx.isFirst && i === 0}
            />
          </li>
        ))}
      </BlockMotion>
    </div>
  );
}
