'use client';

import { Languages, Lock } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { MediaUrlPicker } from '@/components/admin/media/MediaPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox, Switch } from '@/components/ui/controls';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/dialog';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { localeNames, localePath, type Locale } from '@/lib/i18n/routing';
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, type PageSettings } from '@/lib/pagebuilder/validation';
import { cn, truncate } from '@/lib/utils';

export type SeoContext = {
  siteUrl: string;
  /** e.g. "%s | Brand" with brand tokens already filled */
  titleTemplate: string;
  defaultDescription: string;
  /** {brand}, {city} … → values, for the snippet preview */
  tokens: Record<string, string>;
};

export type SiblingInfo = { locale: Locale; id: string | null; hasDefault: boolean };

function fill(text: string, tokens: Record<string, string>): string {
  return text.replace(/\{([a-z_]+)\}/gi, (match, key: string) => tokens[key.toLowerCase()] ?? match);
}

function Counter({ length, max }: { length: number; max: number }) {
  return (
    <span
      className={cn('tabular-nums', length > max ? 'font-semibold text-amber-700' : 'text-muted-foreground')}
    >
      {length}/{max}
      {length > max ? ' – Google will cut this off' : ''}
    </span>
  );
}

/**
 * Page settings drawer: title, address, SEO (with a Google result preview),
 * social image, indexing, structured data and the language versions.
 * Every change goes through the same undo history and autosave as block edits
 * and is applied to the live page on Publish.
 */
export function PageSettingsDrawer({
  open,
  onOpenChange,
  settings,
  errors,
  onChange,
  locale,
  slugLocked,
  siblings,
  seo,
  aiConfigured,
  translating,
  creatingSibling,
  onTranslate,
  onCreateSibling,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: PageSettings;
  errors: Record<string, string>;
  onChange: (patch: Partial<PageSettings>, coalesce?: string) => void;
  locale: Locale;
  slugLocked: boolean;
  siblings: SiblingInfo[];
  seo: SeoContext;
  aiConfigured: boolean;
  translating: boolean;
  creatingSibling: boolean;
  onTranslate: () => void;
  onCreateSibling: () => void;
}) {
  const id = useId();
  const isHome = settings.slug === 'home';
  const path = localePath(locale, isHome ? '/' : `/${settings.slug}`);
  const host = seo.siteUrl.replace(/^https?:\/\//, '');
  const snippetTitle = settings.seoTitle.trim()
    ? fill(settings.seoTitle, seo.tokens)
    : isHome
      ? fill(settings.title, seo.tokens)
      : seo.titleTemplate.replace('%s', fill(settings.title, seo.tokens));
  const snippetDescription = fill(settings.seoDescription.trim() || seo.defaultDescription, seo.tokens);
  const text = (key: 'title' | 'slug' | 'seoTitle' | 'seoDescription' | 'canonical' | 'ogImage') => ({
    value: settings[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange({ [key]: e.target.value }, `settings:${key}`),
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="max-w-lg gap-6">
        <SheetHeader>
          <SheetTitle>Page settings</SheetTitle>
          <SheetDescription>
            Saved with the draft. They apply to the live page when you publish.
          </SheetDescription>
        </SheetHeader>

        <section className="space-y-4">
          <Field id={`${id}-title`} label="Page title" required error={errors.title}>
            <Input {...fieldAria(`${id}-title`, errors.title)} maxLength={160} {...text('title')} />
          </Field>
          <Field
            id={`${id}-slug`}
            label="Address (slug)"
            error={errors.slug}
            hint={
              slugLocked
                ? 'Built-in page: the address is fixed because menus and links point to it.'
                : `Lowercase letters, numbers and hyphens. Changing the address of a published page adds a redirect from the old one.`
            }
          >
            <div className="relative">
              <Input
                {...fieldAria(`${id}-slug`, errors.slug, true)}
                disabled={slugLocked}
                maxLength={120}
                className={slugLocked ? 'pr-9' : undefined}
                value={settings.slug}
                onChange={(e) =>
                  onChange(
                    { slug: e.target.value.toLowerCase().replace(/[^a-z0-9/-]+/g, '-') },
                    'settings:slug',
                  )
                }
              />
              {slugLocked ? (
                <Lock
                  className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              ) : null}
            </div>
          </Field>
        </section>

        <section className="space-y-4">
          <h3 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Search engines (SEO)
          </h3>
          <div className="rounded-lg border border-border bg-white p-4" aria-label="Google result preview">
            <p className="text-xs text-[#4d5156]">
              {host}
              {path === '/'
                ? ''
                : path
                    .split('/')
                    .filter(Boolean)
                    .map((part) => ` › ${part}`)
                    .join('')}
            </p>
            <p className="mt-0.5 text-lg leading-snug text-[#1a0dab]">
              {truncate(snippetTitle || 'Page title', 70)}
            </p>
            <p className="mt-0.5 text-sm leading-snug text-[#4d5156]">
              {truncate(snippetDescription || 'Add a description to control this text.', SEO_DESCRIPTION_MAX)}
            </p>
          </div>
          <Field
            id={`${id}-seo-title`}
            label="SEO title"
            error={errors.seoTitle}
            hint={
              <span className="flex justify-between gap-3">
                <span>Leave empty to use the page title.</span>
                <Counter length={settings.seoTitle.length} max={SEO_TITLE_MAX} />
              </span>
            }
          >
            <Input
              {...fieldAria(`${id}-seo-title`, errors.seoTitle, true)}
              maxLength={160}
              {...text('seoTitle')}
            />
          </Field>
          <Field
            id={`${id}-seo-description`}
            label="SEO description"
            error={errors.seoDescription}
            hint={
              <span className="flex justify-between gap-3">
                <span>One or two sentences shown under the title in search results.</span>
                <Counter length={settings.seoDescription.length} max={SEO_DESCRIPTION_MAX} />
              </span>
            }
          >
            <Textarea
              {...fieldAria(`${id}-seo-description`, errors.seoDescription, true)}
              rows={3}
              maxLength={400}
              className="min-h-[84px]"
              {...text('seoDescription')}
            />
          </Field>
          <Field
            id={`${id}-og`}
            label="Social sharing image (OG image)"
            error={errors.ogImage}
            hint="Shown when the page is shared on WhatsApp, Facebook or LinkedIn. 1200 × 630 px works best."
          >
            <MediaUrlPicker
              kind="image"
              value={settings.ogImage || null}
              onChange={(url) => onChange({ ogImage: url ?? '' })}
            />
            <Input
              {...fieldAria(`${id}-og`, errors.ogImage, true)}
              inputMode="url"
              placeholder="Image address (optional)"
              maxLength={600}
              {...text('ogImage')}
            />
          </Field>
          <Field
            id={`${id}-canonical`}
            label="Canonical URL"
            error={errors.canonical}
            hint="Only when this page duplicates another one. Leave empty otherwise."
          >
            <Input
              {...fieldAria(`${id}-canonical`, errors.canonical, true)}
              inputMode="url"
              placeholder="/original-page"
              maxLength={600}
              {...text('canonical')}
            />
          </Field>
          <ToggleRow
            id={`${id}-noindex`}
            label="Hide from search engines (noindex)"
            hint="Also removes the page from the sitemap."
            checked={settings.noindex}
            onChange={(noindex) => onChange({ noindex })}
          />
        </section>

        <section className="space-y-3">
          <h3 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Structured data (schema)
          </h3>
          <ToggleRow
            id={`${id}-faq`}
            label="FAQ schema"
            hint="From the FAQ sections on this page."
            checked={settings.schemaToggles.faq}
            onChange={(faq) => onChange({ schemaToggles: { ...settings.schemaToggles, faq } })}
          />
          <ToggleRow
            id={`${id}-breadcrumb`}
            label="Breadcrumb schema"
            hint="Home › this page."
            checked={settings.schemaToggles.breadcrumb}
            onChange={(breadcrumb) => onChange({ schemaToggles: { ...settings.schemaToggles, breadcrumb } })}
          />
          <ToggleRow
            id={`${id}-howto`}
            label="HowTo schema"
            hint="For step-by-step pages such as “How to order”."
            checked={settings.schemaToggles.howto}
            onChange={(howto) => onChange({ schemaToggles: { ...settings.schemaToggles, howto } })}
          />
        </section>

        <section className="space-y-3">
          <h3 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Language versions
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            <li className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
              <span className="font-medium">{localeNames[locale]}</span>
              <Badge variant="neutral">Editing now</Badge>
            </li>
            {siblings.map((sibling) => (
              <li key={sibling.locale} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="font-medium">{localeNames[sibling.locale]}</span>
                {sibling.id ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/pages/${sibling.id}`}>Open editor</Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" loading={creatingSibling} onClick={onCreateSibling}>
                    {sibling.hasDefault ? 'Edit built-in version' : 'Create version'}
                  </Button>
                )}
              </li>
            ))}
          </ul>

          {settings.translationPending ? (
            <Alert tone="warning" title="AI translation – not reviewed yet">
              <p>
                Read every section, fix anything that sounds wrong, then confirm. Publishing stays locked
                until you do.
              </p>
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 font-medium">
                <Checkbox
                  checked={false}
                  onCheckedChange={(checked) =>
                    checked === true ? onChange({ translationPending: false }) : undefined
                  }
                />
                I have reviewed this translation
              </label>
            </Alert>
          ) : null}

          <div className="rounded-lg border border-border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Languages className="size-4" aria-hidden="true" />
              Translate with AI, then review
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {locale === 'en'
                ? 'Creates a Hindi DRAFT from this English page. '
                : 'Replaces this Hindi draft with a fresh translation of the English page (the current draft is kept in History). '}
              Nothing is published automatically: a person must review the Hindi text first.
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              disabled={!aiConfigured}
              loading={translating}
              onClick={onTranslate}
            >
              {locale === 'en' ? 'Translate to Hindi' : 'Re-translate from English'}
            </Button>
            {aiConfigured ? null : (
              <p className="mt-2 text-xs text-muted-foreground">
                AI translation is off. Add ANTHROPIC_API_KEY on the server to enable it.
              </p>
            )}
          </div>
        </section>
      </SheetContent>
    </Sheet>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
