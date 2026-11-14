import { getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion';
import { cn } from '@/lib/utils';
import { SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import { ContactDetails } from './ContactDetails';

import type { ContactFormProps } from './schema';
import { EnquiryFormLazy } from './EnquiryFormLazy';

/**
 * CONTACT / ENQUIRY FORM — heading and contact details are server HTML; only the form
 * itself is a client island (it needs submit state). The same block serves general
 * enquiries, dealership requests (business fields required) and the catalog download
 * (lead capture: the download button appears after the form is accepted).
 */
export async function ContactForm({ block, props, ctx }: BlockProps<ContactFormProps>) {
  const t = await getTranslations('forms.contact');
  const off = ctx.isFirst || block.animation === 'none';
  const formId = `enquiry-${block.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <div
      className={cn(
        'container grid gap-12',
        props.showContactDetails && 'lg:grid-cols-[1.15fr_0.85fr] lg:gap-20',
      )}
    >
      <div
        className={cn(!props.showContactDetails && 'max-w-3xl', block.style.align === 'center' && 'mx-auto')}
      >
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          as={ctx.isFirst ? 'h1' : 'h2'}
          animate={!ctx.isFirst}
        />
        <Reveal
          disabled={off}
          speed={block.animationSpeed}
          delay={block.animationDelay}
          className="mt-8 lg:mt-10"
        >
          <EnquiryFormLazy
            formId={formId}
            enquiryType={props.enquiryType}
            showBusinessFields={props.showBusinessFields}
            submitLabel={props.submitLabel}
            successMessage={props.successMessage}
            downloadUrl={props.downloadUrl}
          />
        </Reveal>
      </div>
      {props.showContactDetails ? (
        <aside
          aria-labelledby={`${formId}-details`}
          className="self-start rounded-xl border border-border bg-card p-6 text-card-foreground shadow-soft lg:sticky lg:top-[calc(var(--header-h)+1.5rem)] lg:p-8"
        >
          <h3 id={`${formId}-details`} className="mb-6 text-display-sm">
            {t('title')}
          </h3>
          <ContactDetails settings={ctx.settings} locale={ctx.locale} />
        </aside>
      ) : null}
    </div>
  );
}
