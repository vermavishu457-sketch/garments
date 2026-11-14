import { ArrowUpRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { getCategories } from '@/lib/data/catalog';
import { Link } from '@/lib/i18n/navigation';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import type { CategoryGridProps } from './schema';

export async function CategoryGrid({ block, props, ctx }: BlockProps<CategoryGridProps>) {
  const [categories, t] = await Promise.all([getCategories(ctx.locale), getTranslations('catalog')]);
  const items = categories.slice(0, props.limit);
  if (items.length === 0) return null;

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
        className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4"
      >
        {items.map((category, i) => (
          <li key={category.id} className="group relative">
            <Link
              href={`/products/${category.slug}`}
              data-cursor={t('card.view')}
              className="relative block aspect-[4/5] overflow-hidden rounded-lg bg-ink-800 text-paper"
            >
              <SiteImage
                image={{ url: category.image ?? '', alt: '' }}
                sizes="(min-width: 1280px) 22vw, (min-width: 768px) 31vw, 47vw"
                priority={ctx.isFirst && i < 2}
                className="opacity-90 transition-transform duration-700 ease-out-expo lg:group-hover:scale-105"
              />
              <span
                className="absolute inset-0 bg-gradient-to-t from-ink-950/85 via-ink-950/10 to-transparent"
                aria-hidden="true"
              />
              <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 sm:p-5">
                <span>
                  <span className="block font-display text-xl leading-tight sm:text-2xl">
                    {category.name}
                  </span>
                  {props.showMoq && category.moq ? (
                    <span className="mt-1 block text-xs text-paper/75">
                      {t('card.moq', { count: category.moq })}
                    </span>
                  ) : null}
                </span>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-paper text-ink transition-transform duration-300 ease-out-quart lg:translate-y-2 lg:opacity-0 lg:group-hover:translate-y-0 lg:group-hover:opacity-100">
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </BlockMotion>
    </div>
  );
}
