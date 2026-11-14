import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { CatalogFacets } from '@/lib/data/catalog';
import { cn } from '@/lib/utils';
import type { CatalogQuery } from './filters';

const GENDERS = ['men', 'women', 'kids', 'unisex'];

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-border py-5">
      <legend className="float-left mb-3 w-full text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {legend}
      </legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

/** Checkbox / radio rendered as a pill; the real input stays in the DOM (sr-only) for forms + a11y. */
function Pill({
  type = 'checkbox',
  name,
  value,
  checked,
  children,
}: {
  type?: 'checkbox' | 'radio';
  name: string;
  value: string;
  checked: boolean;
  children: ReactNode;
}) {
  return (
    <label className="cursor-pointer">
      <input type={type} name={name} value={value} defaultChecked={checked} className="peer sr-only" />
      <span className="inline-flex min-h-10 items-center rounded-full border border-input bg-card px-3.5 text-sm font-medium transition-colors peer-checked:border-ink peer-checked:bg-ink peer-checked:text-paper peer-focus-visible:ring-2 peer-focus-visible:ring-ring lg:min-h-9">
        {children}
      </span>
    </label>
  );
}

const numberInput =
  'h-10 w-full rounded-md border border-input bg-card px-3 text-base tabular-nums placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm';

function Range({
  id,
  names,
  values,
  placeholders,
  labels,
}: {
  id: string;
  names: [string, string];
  values: [number | undefined, number | undefined];
  placeholders: [number | undefined, number | undefined];
  labels: [string, string];
}) {
  return (
    <div className="flex items-center gap-2">
      {[0, 1].map((i) => (
        <div key={i} className="flex-1">
          <label htmlFor={`${id}-${i}`} className="sr-only">
            {labels[i]}
          </label>
          <input
            id={`${id}-${i}`}
            type="number"
            inputMode="numeric"
            min={0}
            name={names[i]}
            defaultValue={values[i] ?? ''}
            placeholder={placeholders[i] !== undefined ? String(placeholders[i]) : labels[i]}
            className={numberInput}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Catalog filters as a plain GET form: no JavaScript, the browser builds the
 * URL. Rendered twice (desktop sidebar + mobile <details>), hence `idPrefix`.
 */
export async function FilterForm({
  idPrefix,
  action,
  clearHref,
  query,
  facets,
  className,
}: {
  idPrefix: string;
  /** locale-prefixed path of the current listing */
  action: string;
  clearHref: string;
  query: CatalogQuery;
  facets: CatalogFacets;
  className?: string;
}) {
  const t = await getTranslations('catalog');
  const has = (values: string[], value: string) =>
    values.some((v) => v.toLowerCase() === value.toLowerCase());
  const genders = GENDERS.filter((g) => facets.genders.includes(g));

  return (
    <form action={action} method="get" className={cn('text-sm', className)}>
      {/* keep the search text and sort order when filters are applied */}
      {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
      {query.sort !== 'featured' ? <input type="hidden" name="sort" value={query.sort} /> : null}

      <Group legend={t('filters.channel')}>
        <div className="flex flex-wrap gap-2">
          <Pill type="radio" name="channel" value="" checked={!query.channel}>
            {t('filters.channelAll')}
          </Pill>
          <Pill type="radio" name="channel" value="retail" checked={query.channel === 'retail'}>
            {t('filters.channelRetail')}
          </Pill>
          <Pill type="radio" name="channel" value="b2b" checked={query.channel === 'b2b'}>
            {t('filters.channelB2b')}
          </Pill>
        </div>
      </Group>

      {genders.length > 1 ? (
        <Group legend={t('filters.gender')}>
          <div className="flex flex-wrap gap-2">
            {genders.map((gender) => (
              <Pill key={gender} name="gender" value={gender} checked={has(query.gender, gender)}>
                {t(`gender.${gender}`)}
              </Pill>
            ))}
          </div>
        </Group>
      ) : null}

      {facets.fabrics.length > 0 ? (
        <Group legend={t('filters.fabric')}>
          <div className="flex flex-wrap gap-2">
            {facets.fabrics.map((fabric) => (
              <Pill key={fabric} name="fabric" value={fabric} checked={has(query.fabric, fabric)}>
                {fabric}
              </Pill>
            ))}
          </div>
        </Group>
      ) : null}

      {facets.gsm ? (
        <Group legend={t('filters.gsm')}>
          <Range
            id={`${idPrefix}-gsm`}
            names={['gsm_min', 'gsm_max']}
            values={[query.gsmMin, query.gsmMax]}
            placeholders={[facets.gsm.min, facets.gsm.max]}
            labels={[t('filters.min'), t('filters.max')]}
          />
        </Group>
      ) : null}

      {facets.colors.length > 0 ? (
        <Group legend={t('filters.color')}>
          <div className="flex flex-wrap gap-2">
            {facets.colors.map((color) => (
              <Pill key={color} name="color" value={color} checked={has(query.color, color)}>
                {color}
              </Pill>
            ))}
          </div>
        </Group>
      ) : null}

      {facets.sizes.length > 0 ? (
        <Group legend={t('filters.size')}>
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((size) => (
              <Pill key={size} name="size" value={size} checked={has(query.size, size)}>
                {size}
              </Pill>
            ))}
          </div>
        </Group>
      ) : null}

      {facets.price ? (
        <Group legend={t('filters.price')}>
          <Range
            id={`${idPrefix}-price`}
            names={['price_min', 'price_max']}
            values={[query.priceMin, query.priceMax]}
            placeholders={[facets.price.min, facets.price.max]}
            labels={[t('filters.min'), t('filters.max')]}
          />
        </Group>
      ) : null}

      {facets.moq ? (
        <Group legend={t('filters.moq')}>
          <label htmlFor={`${idPrefix}-moq`} className="mb-1.5 block text-xs text-muted-foreground">
            {t('filters.moqHint')}
          </label>
          <input
            id={`${idPrefix}-moq`}
            type="number"
            inputMode="numeric"
            min={1}
            name="moq_max"
            defaultValue={query.moqMax ?? ''}
            placeholder={String(facets.moq.max)}
            className={numberInput}
          />
        </Group>
      ) : null}

      <Group legend={t('filters.customization')}>
        <label className="flex min-h-10 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="custom"
            value="1"
            defaultChecked={query.customizable}
            className="size-5 rounded border-input accent-[rgb(var(--ink-900))]"
          />
          <span>{t('filters.customizable')}</span>
        </label>
      </Group>

      <div className="sticky bottom-0 flex gap-2 border-t border-border bg-background py-4">
        <Button type="submit" className="flex-1">
          {t('filters.apply')}
        </Button>
        <Button asChild variant="outline">
          <a href={clearHref}>{t('filters.clear')}</a>
        </Button>
      </div>
    </form>
  );
}
