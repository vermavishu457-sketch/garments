import { Phone, Plus } from 'lucide-react';
import { BlockIcon, WhatsAppIcon } from '@/components/blocks/shared/icons';
import { ButtonLink, SectionHeading, SmartLink, TextLink } from '@/components/blocks/shared/parts';
import { ProductCard } from '@/components/catalog/ProductCard';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { JsonLd } from '@/components/seo/JsonLd';
import { Button } from '@/components/ui/button';
import type { ProductCardView } from '@/lib/data/catalog';
import type { Locale } from '@/lib/i18n/routing';
import type { IconName, LinkValue } from '@/lib/pagebuilder/types';
import type { Crumb } from '@/lib/seo/jsonld';
import { cn } from '@/lib/utils';

/**
 * View for the programmatic SEO landing pages (lib/seo/programmatic.tsx builds the model
 * from the catalog). Pure server component, no client JS: the answer-first summary, spec
 * table, MOQ table and FAQs are all plain HTML so crawlers and AI assistants can quote
 * them. The header is the LCP element and is never animated.
 */
export type Fact = { label: string; value: string };

export type LandingModel = {
  locale: Locale;
  crumbs: Crumb[];
  eyebrow: string;
  h1: string;
  /** 2–3 factual sentences built from catalog data */
  summary: string;
  /** shown when the page is generated from the labelled sample catalog */
  sampleNotice: boolean;
  updatedLabel: string;
  keyFacts: Fact[];
  specs: { title: string; intro: string; rows: Fact[] };
  pricing: {
    title: string;
    intro: string;
    rows: Array<{
      name: string;
      href: string;
      fabric: string;
      gsm: string;
      moq: string;
      leadTime: string;
      price: string;
    }>;
    note: string;
  };
  /** the section that makes each page type different (factory location / payment terms / branding options) */
  detail: {
    eyebrow: string;
    title: string;
    paragraphs: string[];
    facts: Fact[];
    table: { columns: string[]; rows: string[][] } | null;
    links: LinkValue[];
  };
  products: { title: string; intro: string; items: ProductCardView[]; all: LinkValue };
  steps: { title: string; intro: string; items: Array<{ icon: IconName; title: string; text: string }> };
  faqs: { title: string; items: Array<{ question: string; answer: string }> };
  related: { title: string; links: LinkValue[] };
  cta: {
    title: string;
    text: string;
    whatsappHref: string | null;
    phone: string | null;
    phoneHref: string | null;
  };
  jsonLd: Array<Record<string, unknown>>;
};

const th = 'py-3 pr-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground';

function FactTable({ rows, className }: { rows: Fact[]; className?: string }) {
  return (
    <table className={cn('w-full border-collapse text-left', className)}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-border align-top">
            <th scope="row" className="w-2/5 py-4 pr-4 text-sm font-semibold text-muted-foreground">
              {row.label}
            </th>
            <td className="py-4 leading-relaxed">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ProgrammaticLanding({ model }: { model: LandingModel }) {
  const { specs, pricing, detail, products, steps, faqs, related, cta } = model;
  return (
    // The content is English only; on /hi/… the page <html> is hi-IN, so mark the language here.
    <article lang={model.locale === 'hi' ? 'en-IN' : undefined}>
      {/* ---- answer-first header (LCP: plain server-rendered text, no animation) ---- */}
      <header className="container pb-section-sm pt-8 lg:pt-12">
        <Breadcrumbs items={model.crumbs} locale={model.locale} className="mb-8" />
        <p className="eyebrow mb-4">{model.eyebrow}</p>
        <h1 className="max-w-[20ch] text-display-xl">{model.h1}</h1>
        <p className="mt-6 max-w-3xl text-lg leading-relaxed lg:text-xl">{model.summary}</p>
        {model.sampleNotice ? (
          <p
            role="note"
            className="mt-6 max-w-3xl rounded-lg border border-dashed border-amber-500 bg-amber-50 p-4 text-sm text-amber-950"
          >
            Sample data: the products, MOQ and prices on this page come from the demo catalog and are not real
            offers. This page is not indexed until real products are published.
          </p>
        ) : null}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ButtonLink link={{ label: 'Get a bulk quote', href: '/bulk-order#quote' }} variant="brand" />
          {cta.whatsappHref ? (
            <Button asChild variant="outline" size="lg">
              <a href={cta.whatsappHref} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon className="size-5" />
                WhatsApp us
              </a>
            </Button>
          ) : null}
        </div>
        <p className="mt-6 text-sm text-muted-foreground">{model.updatedLabel}</p>

        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-foreground/20 pt-8 lg:grid-cols-4">
          {model.keyFacts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {fact.label}
              </dt>
              <dd className="mt-2 font-display text-display-sm font-medium tabular-nums">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {/* ---- specification table ---- */}
      <section className="bg-paper-200 py-section" aria-labelledby="pp-specs">
        <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div id="pp-specs">
            <SectionHeading eyebrow="Specifications" title={specs.title} intro={specs.intro} />
          </div>
          <FactTable rows={specs.rows} className="border-t border-foreground/30" />
        </div>
      </section>

      {/* ---- MOQ and price tiers per style ---- */}
      <section className="py-section" aria-labelledby="pp-moq">
        <div className="container">
          <div id="pp-moq">
            <SectionHeading eyebrow="MOQ & pricing" title={pricing.title} intro={pricing.intro} />
          </div>
          <div className="mt-10 overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-left">
              <thead>
                <tr className="border-b border-foreground/30">
                  {['Style', 'Fabric', 'GSM', 'MOQ', 'Lead time', 'Bulk price per piece'].map((column) => (
                    <th key={column} scope="col" className={th}>
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pricing.rows.map((row) => (
                  <tr key={row.href} className="border-b border-border align-top">
                    <th scope="row" className="py-4 pr-4 font-semibold">
                      <SmartLink
                        href={row.href}
                        className="underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand"
                      >
                        {row.name}
                      </SmartLink>
                    </th>
                    <td className="py-4 pr-4 text-muted-foreground">{row.fabric}</td>
                    <td className="py-4 pr-4 tabular-nums text-muted-foreground">{row.gsm}</td>
                    <td className="whitespace-nowrap py-4 pr-4 tabular-nums">{row.moq}</td>
                    <td className="whitespace-nowrap py-4 pr-4 tabular-nums text-muted-foreground">
                      {row.leadTime}
                    </td>
                    <td className="py-4 tabular-nums">{row.price}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-sm text-muted-foreground">{pricing.note}</p>
        </div>
      </section>

      {/* ---- page-type specific facts ---- */}
      <section className="bg-paper-200 py-section" aria-labelledby="pp-detail">
        <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div id="pp-detail">
            <SectionHeading eyebrow={detail.eyebrow} title={detail.title} />
            <div className="mt-6 flex flex-col items-start gap-3">
              {detail.links.map((link) => (
                <TextLink key={link.href} link={link} />
              ))}
            </div>
          </div>
          <div>
            {detail.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mb-5 max-w-2xl text-lg leading-relaxed">
                {paragraph}
              </p>
            ))}
            {detail.facts.length > 0 ? (
              <FactTable rows={detail.facts} className="mt-2 border-t border-foreground/30" />
            ) : null}
            {detail.table ? (
              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[28rem] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-foreground/30">
                      {detail.table.columns.map((column) => (
                        <th key={column} scope="col" className={th}>
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.table.rows.map((row) => (
                      <tr key={row[0]} className="border-b border-border">
                        {row.map((cell, i) =>
                          i === 0 ? (
                            <th key={i} scope="row" className="py-4 pr-4 font-semibold">
                              {cell}
                            </th>
                          ) : (
                            <td key={i} className="py-4 pr-4 tabular-nums text-muted-foreground">
                              {cell}
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ---- the category's products ---- */}
      <section className="py-section" aria-labelledby="pp-products">
        <div className="container">
          <div id="pp-products" className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
            <SectionHeading eyebrow="Catalog" title={products.title} intro={products.intro} />
            <ButtonLink link={products.all} variant="default" size="default" />
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
            {products.items.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---- how bulk ordering works ---- */}
      <section className="section-ink py-section" aria-labelledby="pp-steps">
        <div className="container">
          <div id="pp-steps" className="mb-10 lg:mb-14">
            <SectionHeading eyebrow="How it works" title={steps.title} intro={steps.intro} />
          </div>
          <ol className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
            {steps.items.map((step, i) => (
              <li key={step.title} className="border-t border-foreground/20 pt-5">
                <div className="mb-5 flex items-center justify-between">
                  <span className="font-mono text-sm text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <BlockIcon name={step.icon} className="size-6 text-brand" />
                </div>
                <h3 className="font-sans text-lg font-semibold leading-snug tracking-normal">{step.title}</h3>
                <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
          <TextLink link={{ label: 'Full bulk order process', href: '/bulk-order' }} className="mt-10" />
        </div>
      </section>

      {/* ---- FAQs: native <details>, answers are in the HTML ---- */}
      {faqs.items.length > 0 ? (
        <section className="py-section" aria-labelledby="pp-faq">
          <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
            <div id="pp-faq">
              <SectionHeading eyebrow="FAQ" title={faqs.title} />
              <TextLink link={{ label: 'How to order & pay', href: '/how-to-order' }} className="mt-6" />
            </div>
            <div className="border-t border-border">
              {faqs.items.map((item) => (
                <details key={item.question} className="group border-b border-border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-base font-semibold transition-colors hover:text-brand-strong lg:text-lg [&::-webkit-details-marker]:hidden">
                    {item.question}
                    <Plus
                      className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="max-w-2xl whitespace-pre-line pb-6 pr-10 leading-relaxed text-muted-foreground">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* ---- internal links to sibling pages ---- */}
      {related.links.length > 0 ? (
        <nav className="bg-paper-200 py-section-sm" aria-labelledby="pp-related">
          <div className="container">
            <h2 id="pp-related" className="eyebrow mb-6">
              {related.title}
            </h2>
            <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
              {related.links.map((link) => (
                <li key={link.href}>
                  <SmartLink
                    href={link.href}
                    className="inline-flex min-h-11 items-center underline decoration-foreground/25 underline-offset-[6px] transition-colors hover:decoration-brand"
                  >
                    {link.label}
                  </SmartLink>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      ) : null}

      {/* ---- closing call to action ---- */}
      <section className="section-brand py-section">
        <div className="container">
          <h2 className="max-w-[20ch] text-display-xl">{cta.title}</h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink/80">{cta.text}</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <ButtonLink
              link={{ label: 'Get a bulk quote', href: '/bulk-order#quote' }}
              variant="default"
              size="xl"
            />
            {cta.whatsappHref ? (
              <Button asChild variant="outline" size="xl" className="border-ink/40 hover:border-ink">
                <a href={cta.whatsappHref} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon className="size-5" />
                  WhatsApp us
                </a>
              </Button>
            ) : null}
            {cta.phone && cta.phoneHref ? (
              <Button asChild variant="ghost" size="xl">
                <a href={cta.phoneHref}>
                  <Phone aria-hidden="true" />
                  {cta.phone}
                </a>
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <JsonLd data={model.jsonLd} />
    </article>
  );
}
