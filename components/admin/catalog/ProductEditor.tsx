'use client';

import { CopyPlus, ExternalLink, Languages, Plus, Save, Trash } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { RichTextEditor } from '@/components/admin/RichTextEditor';
import { MediaGalleryPicker, MediaPicker } from '@/components/admin/media/MediaPicker';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/controls';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import {
  deleteProduct,
  duplicateProduct,
  saveProduct,
  translateProductToHindi,
} from '@/lib/admin/catalog/product-actions';
import { GENDERS, GST_RATES, publishBlockers } from '@/lib/admin/catalog/schemas';
import type { CategoryOption, ProductEditorData, SizeChartOption } from '@/lib/admin/catalog/types';
import { cn, formatDate, slugify, stripHtml } from '@/lib/utils';
import { FaqEditor, faqPayload } from './FaqEditor';
import {
  ErrorList,
  SelectField,
  TextAreaField,
  TextField,
  ToggleField,
  useSave,
  type FieldErrors,
} from './fields';
import { SnippetPreview } from './SnippetPreview';
import { TierEditor } from './TierEditor';
import { VariantMatrix } from './VariantMatrix';

type Props = {
  initial: ProductEditorData;
  categories: CategoryOption[];
  sizeCharts: SizeChartOption[];
  siteUrl: string;
  brandName: string;
  /** site-wide default for who sees B2B tier prices (Site settings → Catalog) */
  defaultVisibility: string;
  aiConfigured: boolean;
};

const TABS = [
  ['basics', 'Basics'],
  ['specs', 'Specs'],
  ['rules', 'Tax & order rules'],
  ['media', 'Media'],
  ['variants', 'Variants'],
  ['tiers', 'B2B prices'],
  ['seo', 'SEO'],
  ['faqs', 'FAQs'],
] as const;
type TabKey = (typeof TABS)[number][0];

/** Which tab shows the error for a field (so a failed save jumps to the right place). */
const FIELD_TAB: Record<string, TabKey> = {
  name_en: 'basics',
  name_hi: 'basics',
  slug: 'basics',
  category_id: 'basics',
  short_description: 'basics',
  short_description_hi: 'basics',
  description: 'basics',
  description_hi: 'basics',
  fabric: 'specs',
  gsm: 'specs',
  fit: 'specs',
  gender: 'specs',
  season: 'specs',
  wash_care: 'specs',
  specs: 'specs',
  size_chart_id: 'specs',
  hsn_code: 'rules',
  gst_percent: 'rules',
  moq: 'rules',
  lead_time_days: 'rules',
  b2b_price_visibility: 'rules',
  images: 'media',
  video_url: 'media',
  variants: 'variants',
  tiers: 'tiers',
  seo_title: 'seo',
  seo_description: 'seo',
  og_image: 'seo',
  faqs: 'faqs',
};

const VISIBILITY_LABELS: Record<string, string> = {
  public: 'Public – every visitor sees the tier prices',
  range: 'Range – visitors see only “from ₹X to ₹Y”',
  login: 'Login – signed-in customers see the tier prices',
  approved: 'Approved – only approved B2B buyers see them',
};

/**
 * Keeps the open tab while the editor itself is re-mounted with fresh server data
 * after every save (new variant ids, lock flags, updated_at).
 */
export function ProductEditor(props: Props) {
  const [tab, setTab] = useState<TabKey>('basics');
  return <Editor key={props.initial.updated_at ?? 'new'} {...props} tab={tab} onTab={setTab} />;
}

function Editor({
  initial,
  categories,
  sizeCharts,
  siteUrl,
  brandName,
  defaultVisibility,
  aiConfigured,
  tab,
  onTab,
}: Props & { tab: TabKey; onTab: (tab: TabKey) => void }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [dirty, setDirty] = useState(false);
  // a new product's slug follows the name until the admin edits the slug by hand
  const [autoSlug, setAutoSlug] = useState(!initial.id && !initial.slug);
  const [aiDraft, setAiDraft] = useState(false);
  const [aiReviewed, setAiReviewed] = useState(false);
  const [hindiEditorKey, setHindiEditorKey] = useState(0);
  const { pending, errors, run } = useSave();
  const translate = useSave();

  const set = useCallback(<K extends keyof ProductEditorData>(key: K, value: ProductEditorData[K]) => {
    setData((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }, []);
  const setVariants = useCallback(
    (update: (variants: ProductEditorData['variants']) => ProductEditorData['variants']) => {
      setData((current) => ({ ...current, variants: update(current.variants) }));
      setDirty(true);
    },
    [],
  );

  // warn before closing the tab with unsaved edits
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const productId = initial.id ?? '';
  const error = (field: string) => errors[field]?.[0] ?? null;
  const tabHasError = (key: TabKey) => Object.keys(errors).some((field) => FIELD_TAB[field] === key);
  const category = categories.find((c) => c.id === data.category_id);
  const savedCategory = categories.find((c) => c.id === initial.category_id);
  const publicPath = `/products/${category?.slug ?? 'all'}/${data.slug || 'product-slug'}`;
  const blockers = publishBlockers({
    status: data.status,
    images: data.images,
    retail_enabled: data.retail_enabled,
    b2b_enabled: data.b2b_enabled,
    variants: data.variants,
  });
  const missingAlt = data.images.filter((image) => !image.alt.trim()).length;
  const moqNumber = data.moq && Number.isFinite(Number(data.moq)) ? Number(data.moq) : null;

  const chooseCategory = (id: string) => {
    const chosen = categories.find((c) => c.id === id);
    setData((current) => ({
      ...current,
      category_id: id,
      // MOQ / lead time are the client's business decisions: suggested from the category, never invented
      moq: current.moq || (chosen?.default_moq ? String(chosen.default_moq) : ''),
      lead_time_days:
        current.lead_time_days ||
        (chosen?.default_lead_time_days !== null && chosen?.default_lead_time_days !== undefined
          ? String(chosen.default_lead_time_days)
          : ''),
    }));
    setDirty(true);
  };

  const save = (status = data.status) => {
    if (aiDraft && !aiReviewed) {
      onTab('basics');
      toast.error('Review the AI Hindi draft and tick “I have reviewed the Hindi text” before saving.');
      return;
    }
    const payload = {
      ...data,
      status,
      variants: data.variants.map(({ key: _key, locked: _locked, ...variant }) => variant),
      tiers: data.tiers
        .filter((tier) => tier.min_qty !== '' || tier.price_per_piece !== '')
        .map(({ key: _key, ...tier }) => tier),
      specs: data.specs.filter((spec) => spec.label.trim() !== '' || spec.value.trim() !== ''),
      faqs: faqPayload(data.faqs),
    };
    run(() => saveProduct(payload), {
      onSuccess: () => {
        setDirty(false);
        setAiDraft(false);
        if (status !== data.status) setData((current) => ({ ...current, status }));
      },
      onError: (fieldErrors: FieldErrors) => {
        const first = Object.keys(fieldErrors).find((field) => FIELD_TAB[field]);
        if (first) onTab(FIELD_TAB[first]!);
      },
      redirectTo: (saved) => (initial.id ? null : `/admin/products/${saved.id}`),
    });
  };

  const translateToHindi = () => {
    const hasHindi = data.name_hi || data.short_description_hi || stripHtml(data.description_hi);
    if (hasHindi && !window.confirm('Replace the current Hindi text with a new AI draft?')) return;
    translate.run(
      () =>
        translateProductToHindi({
          name: data.name_en,
          short_description: data.short_description,
          description: data.description,
        }),
      {
        refresh: false,
        onSuccess: (draft) => {
          setData((current) => ({
            ...current,
            name_hi: draft.name ?? current.name_hi,
            short_description_hi: draft.short_description ?? current.short_description_hi,
            description_hi: draft.description ?? current.description_hi,
          }));
          setHindiEditorKey((key) => key + 1); // re-mount the rich-text editor with the draft
          setAiDraft(true);
          setAiReviewed(false);
          setDirty(true);
          toast.success('Hindi draft ready – review it before saving.');
        },
      },
    );
  };

  return (
    <div>
      {/* ---- sticky action bar ---------------------------------------------------------- */}
      <div className="sticky top-14 z-20 -mx-4 mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur lg:-mx-8 lg:px-8">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <Badge
            variant={
              initial.status === 'published'
                ? 'success'
                : initial.status === 'archived'
                  ? 'neutral'
                  : 'warning'
            }
          >
            {initial.id ? initial.status : 'new'}
          </Badge>
          {initial.is_demo ? <Badge variant="outline">Demo data</Badge> : null}
          {dirty ? <span className="text-xs font-medium text-amber-700">Unsaved changes</span> : null}
          {!dirty && initial.updated_at ? (
            <span className="text-xs text-muted-foreground">
              Saved {formatDate(initial.updated_at, 'en', 'datetime')}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {initial.id && initial.status === 'published' ? (
            <Button asChild variant="ghost" size="sm">
              <a
                href={`/products/${savedCategory?.slug ?? 'all'}/${initial.slug}`}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink aria-hidden="true" />
                View on site
              </a>
            </Button>
          ) : null}
          {initial.id ? (
            <ActionButton
              variant="ghost"
              size="sm"
              refresh={false}
              action={() => duplicateProduct(productId)}
              confirm={
                dirty ? 'Unsaved changes are not copied. Duplicate the last saved version?' : undefined
              }
              onSuccess={(copy) => router.push(`/admin/products/${copy.id}`)}
            >
              <CopyPlus aria-hidden="true" />
              Duplicate
            </ActionButton>
          ) : null}
          <label className="sr-only" htmlFor="product-status">
            Status
          </label>
          <NativeSelect
            id="product-status"
            value={data.status}
            onChange={(event) => set('status', event.target.value as ProductEditorData['status'])}
            className="h-9 w-36 text-sm"
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </NativeSelect>
          <Button type="button" size="sm" variant="brand" loading={pending} onClick={() => save()}>
            <Save aria-hidden="true" />
            {data.status === 'published' && initial.status !== 'published' ? 'Save & publish' : 'Save'}
          </Button>
        </div>
      </div>

      <div className="mb-5 space-y-3">
        <ErrorList errors={errors.status} />
        {blockers.length && !errors.status ? (
          <Alert tone="warning" title="Before this product can be published">
            <ul className="list-disc pl-5">
              {blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
      </div>

      <Tabs value={tab} onValueChange={(value) => onTab(value as TabKey)}>
        <TabsList className="flex w-full justify-start">
          {TABS.map(([key, label]) => (
            <TabsTrigger key={key} value={key} className="relative">
              {label}
              {key === 'variants' && data.variants.length ? (
                <span className="text-xs font-normal text-muted-foreground">{data.variants.length}</span>
              ) : null}
              {tabHasError(key) ? (
                <span className="size-2 rounded-full bg-destructive">
                  <span className="sr-only">has errors</span>
                </span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* ---- basics ------------------------------------------------------------------- */}
        <TabsContent value="basics" className="space-y-6">
          <Card title="Name & category">
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                id="name_en"
                label="Product name (English)"
                required
                value={data.name_en}
                onChange={(value) => {
                  setData((current) => ({
                    ...current,
                    name_en: value,
                    slug: autoSlug ? slugify(value) : current.slug,
                  }));
                  setDirty(true);
                }}
                error={error('name_en')}
                maxLength={160}
              />
              <TextField
                id="name_hi"
                label="Product name (Hindi)"
                lang="hi"
                value={data.name_hi}
                onChange={(value) => set('name_hi', value)}
                error={error('name_hi')}
                hint="Shown on the Hindi site. Falls back to English when blank."
                maxLength={160}
              />
              <TextField
                id="slug"
                label="URL slug"
                required
                value={data.slug}
                onChange={(value) => {
                  setAutoSlug(false);
                  set(
                    'slug',
                    value
                      .toLowerCase()
                      .replace(/\s+/g, '-')
                      .replace(/[^a-z0-9-]/g, ''),
                  );
                }}
                error={error('slug')}
                hint={
                  initial.id && initial.slug !== data.slug ? (
                    <span className="font-medium text-amber-700">
                      The public URL will change. Add a redirect from the old URL in Content → Redirects.
                    </span>
                  ) : (
                    <span className="break-all">{publicPath}</span>
                  )
                }
                maxLength={80}
              />
              <SelectField
                id="category_id"
                label="Category"
                value={data.category_id}
                onChange={chooseCategory}
                error={error('category_id')}
                hint={
                  categories.length === 0
                    ? 'No categories yet – create one in Catalog → Categories.'
                    : undefined
                }
              >
                <option value="">No category</option>
                {categories.map((option) => (
                  <option key={option.id} value={option.id}>
                    {'— '.repeat(option.depth)}
                    {option.name}
                    {option.is_active ? '' : ' (inactive)'}
                  </option>
                ))}
              </SelectField>
            </div>
            <ToggleField
              id="is_featured"
              label="Featured product"
              description="Featured products are listed first and can be shown on the home page."
              checked={data.is_featured}
              onChange={(checked) => set('is_featured', checked)}
              className="mt-4"
            />
          </Card>

          <Card
            title="Descriptions"
            actions={
              <div className="flex flex-col items-end gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={translateToHindi}
                  loading={translate.pending}
                  disabled={!aiConfigured}
                >
                  <Languages aria-hidden="true" />
                  Translate to Hindi with AI
                </Button>
                {!aiConfigured ? (
                  <p className="text-xs text-muted-foreground">Add ANTHROPIC_API_KEY to enable AI drafts.</p>
                ) : null}
              </div>
            }
          >
            {aiDraft ? (
              <Alert tone="warning" role="status" title="AI draft – review before saving" className="mb-4">
                <p>
                  The Hindi name and descriptions below were written by AI and have{' '}
                  <strong>not been saved</strong>. Read them, fix anything that sounds unnatural or wrong,
                  then confirm.
                </p>
                <label className="mt-2 flex items-center gap-2 font-medium">
                  <Checkbox
                    checked={aiReviewed}
                    onCheckedChange={(checked) => setAiReviewed(checked === true)}
                  />
                  I have reviewed the Hindi text
                </label>
              </Alert>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              <TextAreaField
                id="short_description"
                label="Short description (English)"
                value={data.short_description}
                onChange={(value) => set('short_description', value)}
                error={error('short_description')}
                hint="One or two lines for product cards and search results."
                max={160}
                maxLength={400}
              />
              <TextAreaField
                id="short_description_hi"
                label="Short description (Hindi)"
                lang="hi"
                value={data.short_description_hi}
                onChange={(value) => set('short_description_hi', value)}
                error={error('short_description_hi')}
                max={160}
                maxLength={400}
              />
            </div>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Full description (English)</p>
                <RichTextEditor
                  value={data.description}
                  onChange={(html) => set('description', html)}
                  placeholder="Fabric, construction, fit, where it is used, customisation options…"
                  minHeight={220}
                />
                <ErrorList errors={errors.description} />
              </div>
              <div className="space-y-1.5" lang="hi">
                <p className="text-sm font-medium">Full description (Hindi)</p>
                <RichTextEditor
                  key={hindiEditorKey}
                  value={data.description_hi}
                  onChange={(html) => set('description_hi', html)}
                  placeholder="हिंदी विवरण (खाली छोड़ने पर अंग्रेज़ी दिखेगी)"
                  minHeight={220}
                />
                <ErrorList errors={errors.description_hi} />
              </div>
            </div>
          </Card>
        </TabsContent>

        {/* ---- specs -------------------------------------------------------------------- */}
        <TabsContent value="specs" className="space-y-6">
          <Card title="Fabric & fit">
            <div className="grid gap-4 md:grid-cols-3">
              <TextField
                id="fabric"
                label="Fabric"
                value={data.fabric}
                onChange={(value) => set('fabric', value)}
                error={error('fabric')}
                placeholder="e.g. 100% combed cotton"
              />
              <TextField
                id="gsm"
                label="GSM"
                type="number"
                inputMode="numeric"
                min={60}
                value={data.gsm}
                onChange={(value) => set('gsm', value)}
                error={error('gsm')}
                hint="Fabric weight, 60–1000."
              />
              <TextField
                id="fit"
                label="Fit"
                value={data.fit}
                onChange={(value) => set('fit', value)}
                error={error('fit')}
                placeholder="Regular, oversized, slim…"
              />
              <SelectField
                id="gender"
                label="Gender"
                value={data.gender}
                onChange={(value) => set('gender', value as ProductEditorData['gender'])}
                error={error('gender')}
              >
                {GENDERS.map((gender) => (
                  <option key={gender} value={gender} className="capitalize">
                    {gender[0]!.toUpperCase() + gender.slice(1)}
                  </option>
                ))}
              </SelectField>
              <TextField
                id="season"
                label="Season"
                value={data.season}
                onChange={(value) => set('season', value)}
                error={error('season')}
                placeholder="All season, winter…"
              />
              <SelectField
                id="size_chart_id"
                label="Size chart"
                value={data.size_chart_id}
                onChange={(value) => set('size_chart_id', value)}
                error={error('size_chart_id')}
                hint="Manage charts in Catalog → Size charts."
              >
                <option value="">No size chart</option>
                {sizeCharts.map((chart) => (
                  <option key={chart.id} value={chart.id}>
                    {chart.name} ({chart.unit})
                  </option>
                ))}
              </SelectField>
            </div>
            <TextAreaField
              id="wash_care"
              label="Wash care"
              value={data.wash_care}
              onChange={(value) => set('wash_care', value)}
              error={error('wash_care')}
              className="mt-4"
              rows={2}
            />
          </Card>

          <Card
            title="More specifications"
            description="Label / value rows shown in the product details table."
          >
            <ErrorList errors={errors.specs} />
            <div className="space-y-2">
              {data.specs.map((spec, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    value={spec.label}
                    onChange={(event) =>
                      set(
                        'specs',
                        data.specs.map((row, i) =>
                          i === index ? { ...row, label: event.target.value } : row,
                        ),
                      )
                    }
                    placeholder="Label (e.g. Neck)"
                    aria-label={`Specification ${index + 1} label`}
                    maxLength={80}
                    className="h-10 sm:max-w-[14rem]"
                  />
                  <Input
                    value={spec.value}
                    onChange={(event) =>
                      set(
                        'specs',
                        data.specs.map((row, i) =>
                          i === index ? { ...row, value: event.target.value } : row,
                        ),
                      )
                    }
                    placeholder="Value (e.g. Ribbed crew neck)"
                    aria-label={`Specification ${index + 1} value`}
                    maxLength={300}
                    className="h-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      set(
                        'specs',
                        data.specs.filter((_, i) => i !== index),
                      )
                    }
                    aria-label={`Remove specification ${index + 1}`}
                  >
                    <Trash aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => set('specs', [...data.specs, { label: '', value: '' }])}
              disabled={data.specs.length >= 40}
            >
              <Plus aria-hidden="true" />
              Add specification
            </Button>
          </Card>
        </TabsContent>

        {/* ---- tax & order rules ---------------------------------------------------------- */}
        <TabsContent value="rules" className="space-y-6">
          <Card title="Tax">
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                id="hsn_code"
                label="HSN code"
                inputMode="numeric"
                value={data.hsn_code}
                onChange={(value) => set('hsn_code', value.replace(/\D/g, '').slice(0, 8))}
                error={error('hsn_code')}
                hint="4, 6 or 8 digits. Printed on invoices."
              />
              <SelectField
                id="gst_percent"
                label="GST %"
                value={String(data.gst_percent)}
                onChange={(value) => set('gst_percent', Number(value))}
                error={error('gst_percent')}
                hint="Garment GST depends on the HSN and the sale value per piece – confirm the slab with your CA."
              >
                {GST_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}%
                  </option>
                ))}
              </SelectField>
            </div>
          </Card>

          <Card title="Order rules">
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                id="moq"
                label="MOQ (pieces, bulk orders)"
                required
                type="number"
                inputMode="numeric"
                min={1}
                value={data.moq}
                onChange={(value) => set('moq', value)}
                error={error('moq')}
                hint={
                  category?.default_moq
                    ? `Category default: ${category.default_moq} pieces.`
                    : 'Minimum total pieces per bulk order of this product.'
                }
              />
              <TextField
                id="lead_time_days"
                label="Lead time (days)"
                required
                type="number"
                inputMode="numeric"
                min={0}
                value={data.lead_time_days}
                onChange={(value) => set('lead_time_days', value)}
                error={error('lead_time_days')}
                hint={
                  category?.default_lead_time_days !== null && category?.default_lead_time_days !== undefined
                    ? `Category default: ${category.default_lead_time_days} days.`
                    : 'Production time shown to bulk and made-to-order buyers.'
                }
              />
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <ToggleField
                id="retail_enabled"
                label="Sell at retail (D2C)"
                description="Individual customers can add variants to the cart and pay online."
                checked={data.retail_enabled}
                onChange={(checked) => set('retail_enabled', checked)}
              />
              <ToggleField
                id="b2b_enabled"
                label="Sell in bulk (B2B)"
                description="Shows the bulk order matrix, tier prices and “Request a quote”."
                checked={data.b2b_enabled}
                onChange={(checked) => set('b2b_enabled', checked)}
              />
              <ToggleField
                id="customization_available"
                label="Customisation available"
                description="Buyers can ask for logo print / embroidery, labels, tags and packaging."
                checked={data.customization_available}
                onChange={(checked) => set('customization_available', checked)}
              />
              <ToggleField
                id="made_to_order"
                label="Made to order"
                description={`No stock is counted. The product is always orderable and shows “ships in ${data.lead_time_days || 'X'} days”.`}
                checked={data.made_to_order}
                onChange={(checked) => set('made_to_order', checked)}
              />
            </div>
            <SelectField
              id="b2b_price_visibility"
              label="B2B price visibility"
              value={data.b2b_price_visibility}
              onChange={(value) =>
                set('b2b_price_visibility', value as ProductEditorData['b2b_price_visibility'])
              }
              error={error('b2b_price_visibility')}
              hint="Who can see the wholesale tier prices of this product."
              className="mt-4 md:max-w-xl"
            >
              <option value="">Use the site default ({defaultVisibility})</option>
              {Object.entries(VISIBILITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </Card>
        </TabsContent>

        {/* ---- media ---------------------------------------------------------------------- */}
        <TabsContent value="media" className="space-y-6">
          <Card
            title="Images"
            description="Drag to reorder. The first image is the main image; the second shows on hover."
          >
            <ErrorList errors={errors.images} />
            <MediaGalleryPicker value={data.images} onChange={(images) => set('images', images)} max={24} />
            {missingAlt > 0 ? (
              <p
                className={cn(
                  'mt-3 text-sm',
                  data.status === 'published' ? 'font-medium text-destructive' : 'text-amber-700',
                )}
              >
                {missingAlt} image{missingAlt === 1 ? ' is' : 's are'} missing alt text. Alt text is required
                to publish: describe what is in the photo (colour, garment, view).
              </p>
            ) : null}
          </Card>
          <Card title="Video" description="Optional: a product or factory video shown in the gallery.">
            <div className="grid gap-4 md:grid-cols-2">
              <MediaPicker
                kind="video"
                label="Choose from the media library"
                value={data.video_url ? { url: data.video_url, alt: '' } : null}
                onChange={(media) => set('video_url', media?.url ?? '')}
              />
              <TextField
                id="video_url"
                label="…or paste a video link"
                type="url"
                value={data.video_url}
                onChange={(value) => set('video_url', value.trim())}
                error={error('video_url')}
                hint="YouTube link or a direct .mp4 URL."
                placeholder="https://"
              />
            </div>
          </Card>
        </TabsContent>

        {/* ---- variants (kept mounted so the generator's colour / size lists survive tab switches) ---- */}
        <TabsContent value="variants" forceMount className="data-[state=inactive]:hidden">
          <Card
            title="Variants"
            description="Each colour × size is one SKU with its own retail price (GST-inclusive), MRP, stock and weight."
          >
            <VariantMatrix
              variants={data.variants}
              onChange={setVariants}
              slug={data.slug}
              madeToOrder={data.made_to_order}
              errors={errors.variants}
            />
          </Card>
        </TabsContent>

        {/* ---- B2B tiers ------------------------------------------------------------------ */}
        <TabsContent value="tiers">
          <Card
            title="B2B tier prices"
            description="Price per piece excluding GST, by total quantity across all colours and sizes."
          >
            {!data.b2b_enabled ? (
              <Alert tone="info" className="mb-4">
                Bulk sales are switched off for this product (Tax &amp; order rules), so these prices are not
                shown.
              </Alert>
            ) : null}
            <TierEditor
              tiers={data.tiers}
              onChange={(tiers) => set('tiers', tiers)}
              moq={moqNumber}
              errors={errors.tiers}
            />
          </Card>
        </TabsContent>

        {/* ---- SEO ------------------------------------------------------------------------ */}
        <TabsContent value="seo">
          <Card title="Search & sharing">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <TextField
                  id="seo_title"
                  label="SEO title"
                  value={data.seo_title}
                  onChange={(value) => set('seo_title', value)}
                  error={error('seo_title')}
                  hint="Blank = product name."
                  max={60}
                  maxLength={140}
                />
                <TextAreaField
                  id="seo_description"
                  label="SEO description"
                  value={data.seo_description}
                  onChange={(value) => set('seo_description', value)}
                  error={error('seo_description')}
                  hint="Blank = short description."
                  max={160}
                  maxLength={320}
                />
                <MediaPicker
                  kind="image"
                  label="Social sharing image (optional – defaults to the first product image)"
                  value={data.og_image ? { url: data.og_image, alt: data.name_en } : null}
                  onChange={(media) => set('og_image', media?.url ?? '')}
                />
              </div>
              <SnippetPreview
                title={data.seo_title || (data.name_en ? `${data.name_en} | ${brandName}` : '')}
                description={data.seo_description || data.short_description}
                url={`${siteUrl}${publicPath}`}
              />
            </div>
          </Card>
        </TabsContent>

        {/* ---- FAQs ----------------------------------------------------------------------- */}
        <TabsContent value="faqs">
          <Card title="Product FAQs" description="Shown on the product page, in English and Hindi.">
            <FaqEditor
              faqs={data.faqs}
              onChange={(faqs) => set('faqs', faqs)}
              errors={errors.faqs}
              subject="product"
            />
          </Card>
        </TabsContent>
      </Tabs>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
        {initial.id && initial.status !== 'published' ? (
          <ActionButton
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10"
            refresh={false}
            action={() => deleteProduct(productId)}
            confirm={`Delete “${initial.name_en}” permanently? This cannot be undone.`}
            onSuccess={() => router.push('/admin/products')}
          >
            <Trash aria-hidden="true" />
            Delete product
          </ActionButton>
        ) : (
          <span className="text-xs text-muted-foreground">
            {initial.id ? 'To take a live product off the site, set its status to Archived.' : ''}
          </span>
        )}
        <Button type="button" variant="brand" loading={pending} onClick={() => save()}>
          <Save aria-hidden="true" />
          Save product
        </Button>
      </div>
    </div>
  );
}

function Card({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card shadow-soft">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-3.5">
        <div>
          <h2 className="font-sans text-[0.9375rem] font-semibold tracking-normal">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {actions}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}
