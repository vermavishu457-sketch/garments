import { ArrowUpRight } from 'lucide-react';
import type { BlogPostView } from '@/lib/data/content';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { formatDate } from '@/lib/utils';
import { SiteImage } from '../shared/SiteImage';

/** Article teaser used by the blog-list block and the /blog index. The whole card is one link. */
export function PostCard({
  post,
  locale,
  readLabel,
  priority = false,
  headingLevel: Heading = 'h3',
  sizes = '(min-width: 1024px) 31vw, (min-width: 640px) 46vw, 92vw',
}: {
  post: BlogPostView;
  locale: Locale;
  readLabel: string;
  priority?: boolean;
  headingLevel?: 'h2' | 'h3';
  sizes?: string;
}) {
  return (
    <article className="group relative flex h-full flex-col">
      <div className="relative aspect-[16/10] overflow-hidden rounded-lg bg-paper-300">
        <SiteImage
          image={{ url: post.coverImage ?? '', alt: post.coverAlt ?? '' }}
          sizes={sizes}
          priority={priority}
          className="transition-transform duration-700 ease-out-expo lg:group-hover:scale-105"
        />
      </div>
      <div className="flex flex-1 flex-col pt-5">
        {post.publishedAt ? (
          <time dateTime={post.publishedAt} className="font-mono text-xs text-muted-foreground">
            {formatDate(post.publishedAt, locale, 'long')}
          </time>
        ) : null}
        <Heading className="mt-2 text-display-sm">
          <Link href={`/blog/${post.slug}`} className="after:absolute after:inset-0 after:content-['']">
            {post.title}
          </Link>
        </Heading>
        {post.excerpt ? (
          <p className="mt-3 line-clamp-3 text-[0.9375rem] leading-relaxed text-muted-foreground">
            {post.excerpt}
          </p>
        ) : null}
        <span
          className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-semibold underline decoration-foreground/30 underline-offset-[6px] transition-colors group-hover:decoration-brand"
          aria-hidden="true"
        >
          {readLabel}
          <ArrowUpRight className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </span>
      </div>
    </article>
  );
}
