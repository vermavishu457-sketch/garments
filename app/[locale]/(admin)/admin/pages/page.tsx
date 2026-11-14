import { PageHeader, Panel, FilterBar } from '@/components/admin/ui';
import {
  CreateVersionButton,
  EditPageButton,
  NewPageDialog,
  PageRowMenu,
} from '@/components/pagebuilder/PagesListActions';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { slugToPath } from '@/lib/data/pages';
import { localeNames, localePath, locales, type Locale } from '@/lib/i18n/routing';
import { listAdminPages, type AdminPageEntry, type PageLocaleState } from '@/lib/pagebuilder/drafts';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate } from '@/lib/utils';

export const metadata = { title: 'Pages' };

const STATE: Record<PageLocaleState['state'], { label: string; variant: BadgeProps['variant'] }> = {
  builtin: { label: 'Built-in default', variant: 'neutral' },
  draft: { label: 'Draft', variant: 'warning' },
  published: { label: 'Published', variant: 'success' },
  changes: { label: 'Unpublished changes', variant: 'info' },
};

function LocaleCell({ entry, locale }: { entry: AdminPageEntry; locale: Locale }) {
  const state = entry.locales[locale];
  if (!state) {
    // No version in this language yet: offer to create it from one that exists.
    const source = locales.map((code) => entry.locales[code]).find(Boolean);
    return source ? (
      <CreateVersionButton
        sourceId={source.id}
        slug={entry.slug}
        sourceLocale={source.locale}
        targetLocale={locale}
      />
    ) : null;
  }
  const info = STATE[state.state];
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={info.variant}>{info.label}</Badge>
        {state.needsReview ? <Badge variant="danger">Translation to review</Badge> : null}
        {state.scheduledAt ? (
          <Badge variant="outline">Scheduled {formatDate(state.scheduledAt, 'en', 'datetime')}</Badge>
        ) : null}
      </div>
      {state.state === 'draft' && entry.isBuiltIn ? (
        <p className="text-xs text-muted-foreground">Built-in version is live</p>
      ) : null}
      <EditPageButton
        id={state.id}
        slug={entry.slug}
        locale={locale}
        aria-label={`Edit ${entry.title} (${localeNames[locale]})`}
      />
    </div>
  );
}

/** Admin → Pages: every page of the site (built-in + created here), per language. */
export default async function AdminPagesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('content');
  const q = param(await searchParams, 'q')?.toLowerCase();
  const all = await listAdminPages();
  const entries = q ? all.filter((e) => `${e.title} ${e.slug}`.toLowerCase().includes(q)) : all;

  return (
    <>
      <PageHeader
        title="Pages"
        description="Edit any page of the site with the block editor. Changes stay in a draft until you publish; every publish is kept in the version history."
        actions={<NewPageDialog />}
      />
      {isAdminClientConfigured() ? null : (
        <Alert tone="warning" className="mb-4" title="Demo mode">
          Supabase is not connected, so pages are shown from their built-in content and cannot be edited yet.
        </Alert>
      )}
      <FilterBar q={q} placeholder="Search pages by title or address…" />
      <Panel padded={false}>
        {entries.length === 0 ? (
          <EmptyState
            className="m-5"
            title="No pages found"
            description="Try a different search, or create a new page."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Page</TableHead>
                {locales.map((locale) => (
                  <TableHead key={locale}>{localeNames[locale]}</TableHead>
                ))}
                <TableHead>Last published</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => {
                const states = locales
                  .map((l) => entry.locales[l])
                  .filter((s): s is PageLocaleState => Boolean(s));
                const lastPublished = states
                  .map((s) => s.publishedAt)
                  .filter((d): d is string => Boolean(d))
                  .sort()
                  .at(-1);
                return (
                  <TableRow key={entry.slug}>
                    <TableCell className="align-top">
                      <p className="font-medium">{entry.title}</p>
                      <p className="text-xs text-muted-foreground">{slugToPath(entry.slug)}</p>
                      {entry.isBuiltIn ? (
                        <Badge variant="outline" className="mt-1.5">
                          Built-in
                        </Badge>
                      ) : null}
                    </TableCell>
                    {locales.map((locale) => (
                      <TableCell key={locale} className="align-top">
                        <LocaleCell entry={entry} locale={locale} />
                      </TableCell>
                    ))}
                    <TableCell className="whitespace-nowrap align-top text-sm text-muted-foreground">
                      {lastPublished ? formatDate(lastPublished, 'en', 'datetime') : '—'}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      <PageRowMenu
                        title={entry.title}
                        versions={states.flatMap((s) => (s.id ? [{ id: s.id, locale: s.locale }] : []))}
                        canDelete={!entry.isBuiltIn}
                        livePath={localePath(states[0]?.locale ?? 'en', slugToPath(entry.slug))}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
