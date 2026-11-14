import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { BlockIcon } from '../../shared/icons';
import { BlockMotion, SectionHeading } from '../../shared/parts';
import type { BlockProps } from '../../types';
import type { CertificationsProps } from './schema';

/**
 * CERTIFICATIONS — the only source is `settings.legal.certifications` (Admin → Settings →
 * Legal). There is deliberately no free-text list in the block: a certificate must be
 * entered once, as a fact about the business, and an empty list hides the whole section.
 */
export async function Certifications({ block, props, ctx }: BlockProps<CertificationsProps>) {
  const items = ctx.settings.legal.certifications.filter((c) => c.name.trim());
  if (items.length === 0) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">
        Certifications: hidden on the live site until you add certificates you hold in Admin → Settings →
        Legal.
      </div>
    ) : null;
  }
  const t = await getTranslations('forms.blocks.certifications');
  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.intro}
        align={block.style.align}
        animate={!ctx.isFirst}
        className="mb-10 lg:mb-14"
      />
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        as="ul"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {items.map((item) => (
          <li
            key={`${item.name}-${item.number}`}
            className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 text-card-foreground"
          >
            {item.image ? (
              <span className="relative block size-14 shrink-0">
                <Image
                  src={item.image}
                  alt=""
                  fill
                  sizes="56px"
                  className="object-contain"
                  unoptimized={item.image.endsWith('.svg')}
                />
              </span>
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-strong">
                <BlockIcon name="badge-check" className="size-6" />
              </span>
            )}
            <div className="min-w-0">
              <p className="font-semibold leading-snug">{item.name}</p>
              {item.number ? (
                <p className="mt-1 break-words text-sm text-muted-foreground">
                  {t('number', { number: item.number })}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </BlockMotion>
    </div>
  );
}
