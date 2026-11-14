import {
  OrphanOverrides,
  TranslationsTable,
  type TranslationRow,
} from '@/components/admin/content/TranslationsTable';
import { FilterBar, PageHeader, Pagination, StatCard } from '@/components/admin/ui';
import { NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { loadMessageDefaults } from '@/lib/admin/content/messages-flat';
import { listParams, param, withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { MESSAGE_NAMESPACES } from '@/lib/i18n/messages';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export const metadata = { title: 'Translations' };

export default async function TranslationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('content');
  const sp = await searchParams;
  const { page, pageSize, q, from } = listParams(sp, 40);
  const namespace = param(sp, 'ns');
  const show = param(sp, 'show');
  const configured = isAdminClientConfigured();

  const defaults = await loadMessageDefaults();
  const overrides = new Map<string, { en: string; hi: string }>();
  if (configured) {
    const { data } = await createAdminClient().from('translations').select('key, en, hi').limit(10000);
    for (const row of data ?? []) overrides.set(row.key, { en: row.en ?? '', hi: row.hi ?? '' });
  }

  const all: TranslationRow[] = defaults.map((message) => ({
    ...message,
    overrideEn: overrides.get(message.key)?.en ?? '',
    overrideHi: overrides.get(message.key)?.hi ?? '',
  }));
  const isMissingHindi = (row: TranslationRow) => row.hi === null && row.overrideHi === '';
  const isCustom = (row: TranslationRow) => row.overrideEn !== '' || row.overrideHi !== '';
  const needle = q?.toLowerCase();
  const filtered = all.filter(
    (row) =>
      (!namespace || row.namespace === namespace) &&
      (show !== 'missing' || isMissingHindi(row)) &&
      (show !== 'custom' || isCustom(row)) &&
      (!needle ||
        [row.key, row.en, row.hi ?? '', row.overrideEn, row.overrideHi].some((text) =>
          text.toLowerCase().includes(needle),
        )),
  );
  const known = new Set(defaults.map((message) => message.key));
  const orphans = [...overrides.keys()].filter((key) => !known.has(key));
  const missingCount = all.filter(isMissingHindi).length;

  return (
    <>
      <PageHeader
        title="Translations"
        description="Every button, label and message of the public site in English and Hindi. Type a custom text to replace the built-in one; leave it empty to keep the built-in text. Page content, products and FAQs are translated on their own screens."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to save custom texts. The built-in texts are shown below.
        </Alert>
      ) : null}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="Texts" value={all.length} href="/admin/translations" />
        <StatCard
          label="Missing Hindi"
          value={missingCount}
          tone={missingCount > 0 ? 'warning' : 'success'}
          hint={missingCount > 0 ? 'Hindi pages show English for these' : 'Everything is translated'}
          href={`/admin/translations${withParams({}, { show: 'missing' })}`}
        />
        <StatCard
          label="Customised"
          value={all.filter(isCustom).length}
          href={`/admin/translations${withParams({}, { show: 'custom' })}`}
        />
      </div>
      <FilterBar q={q} placeholder="Search key or text (English or Hindi)…">
        <NativeSelect name="ns" defaultValue={namespace ?? ''} aria-label="Section" className="h-10 w-auto">
          <option value="">All sections</option>
          {MESSAGE_NAMESPACES.map((ns) => (
            <option key={ns} value={ns}>
              {ns}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="show" defaultValue={show ?? ''} aria-label="Show" className="h-10 w-auto">
          <option value="">All texts</option>
          <option value="missing">Missing Hindi</option>
          <option value="custom">Customised</option>
        </NativeSelect>
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState
          title={
            show === 'missing' && !q && !namespace
              ? 'Every text has a Hindi version'
              : 'No texts match these filters'
          }
        />
      ) : (
        <TranslationsTable rows={filtered.slice(from, from + pageSize)} />
      )}
      <Pagination
        page={page}
        pageSize={pageSize}
        total={filtered.length}
        searchParams={sp}
        basePath="/admin/translations"
      />
      <p className="mt-3 text-xs text-muted-foreground">
        Keep placeholders such as <span className="font-mono">{'{brand}'}</span> or{' '}
        <span className="font-mono">{'{count}'}</span> exactly as they are: they are replaced with real values
        on the site.
      </p>
      <OrphanOverrides keys={orphans} />
    </>
  );
}
