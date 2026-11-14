'use client';

import Link from 'next/link';
import { Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import type { AdminSettings } from '@/lib/admin/settings/load';
import { slugify } from '@/lib/utils';
import { RowsEditor } from './RowsEditor';
import { SettingsSection, type FieldSpec, type SectionValue } from './SettingsSection';

const rupee = { prefix: '₹' } as const;

const BRAND: FieldSpec[] = [
  { name: 'name', label: 'Brand name', type: 'text', hint: 'Shown in the header, page titles and e-mails.' },
  {
    name: 'legal_name',
    label: 'Legal name',
    type: 'text',
    hint: 'Registered business name, printed on invoices.',
  },
  { name: 'city', label: 'City', type: 'text' },
  {
    name: 'state',
    label: 'State',
    type: 'state',
    hint: 'State of your GST registration (decides CGST+SGST or IGST).',
  },
  {
    name: 'founded_year',
    label: 'Founded in (year)',
    type: 'number',
    nullable: true,
    min: 1900,
    max: 2100,
    step: 1,
  },
  {
    name: 'logo_url',
    label: 'Logo',
    type: 'image',
    contain: true,
    hint: 'SVG or transparent PNG. Empty = the brand name is shown as text.',
  },
  { name: 'tagline_en', label: 'Tagline (English)', type: 'text' },
  { name: 'tagline_hi', label: 'Tagline (Hindi)', type: 'text', lang: 'hi' },
  {
    name: 'description_en',
    label: 'Short description (English)',
    type: 'textarea',
    hint: 'One or two sentences: used in the footer and as the default search description.',
  },
  { name: 'description_hi', label: 'Short description (Hindi)', type: 'textarea', lang: 'hi' },
];

const CONTACT: FieldSpec[] = [
  { name: 'phone', label: 'Phone', type: 'text', inputType: 'tel' },
  {
    name: 'whatsapp',
    label: 'WhatsApp number',
    type: 'text',
    inputType: 'tel',
    hint: 'Used by every “WhatsApp us” button.',
  },
  { name: 'email', label: 'Sales e-mail', type: 'text', inputType: 'email' },
  { name: 'support_email', label: 'Support e-mail', type: 'text', inputType: 'email' },
  { name: 'address_line1', label: 'Address line 1', type: 'text', wide: true },
  { name: 'address_line2', label: 'Address line 2', type: 'text', wide: true },
  { name: 'city', label: 'City', type: 'text' },
  { name: 'state', label: 'State', type: 'state' },
  { name: 'pincode', label: 'PIN code', type: 'text', mono: true },
  {
    name: 'opening_hours_schema',
    label: 'Opening hours (for Google)',
    type: 'text',
    mono: true,
    hint: 'schema.org format, e.g. Mo-Sa 09:30-18:30',
  },
  { name: 'hours_en', label: 'Working hours (English)', type: 'text' },
  { name: 'hours_hi', label: 'Working hours (Hindi)', type: 'text', lang: 'hi' },
  {
    name: 'map_embed_url',
    label: 'Google Maps embed URL',
    type: 'text',
    inputType: 'url',
    wide: true,
    mono: true,
    hint: 'Google Maps → Share → Embed a map → copy only the src="…" address. Empty = no map on the contact page.',
  },
  {
    name: 'latitude',
    label: 'Latitude',
    type: 'number',
    nullable: true,
    min: -90,
    max: 90,
    hint: 'For the LocalBusiness search listing.',
  },
  { name: 'longitude', label: 'Longitude', type: 'number', nullable: true, min: -180, max: 180 },
];

const LEGAL: FieldSpec[] = [
  {
    name: 'gstin',
    label: 'GSTIN',
    type: 'text',
    mono: true,
    hint: 'Shown in the footer and on invoices once set.',
  },
  { name: 'pan', label: 'PAN', type: 'text', mono: true },
  { name: 'cin', label: 'CIN', type: 'text', mono: true, hint: 'Companies only.' },
  { name: 'udyam', label: 'Udyam (MSME) number', type: 'text', mono: true },
];

const SOCIAL: FieldSpec[] = (
  [
    ['instagram', 'Instagram'],
    ['facebook', 'Facebook'],
    ['linkedin', 'LinkedIn'],
    ['youtube', 'YouTube'],
    ['indiamart', 'IndiaMART profile'],
    ['tradeindia', 'TradeIndia profile'],
    ['google_business', 'Google Business Profile'],
  ] as const
).map(([name, label]) => ({ name, label, type: 'text', inputType: 'url', placeholder: 'https://' }));

const BANK: FieldSpec[] = [
  { name: 'account_name', label: 'Account holder name', type: 'text' },
  { name: 'bank_name', label: 'Bank', type: 'text' },
  { name: 'account_number', label: 'Account number', type: 'text', mono: true },
  { name: 'ifsc', label: 'IFSC', type: 'text', mono: true },
  { name: 'branch', label: 'Branch', type: 'text' },
  { name: 'upi_id', label: 'UPI ID', type: 'text', mono: true, placeholder: 'business@bank' },
];

const COMMERCE: FieldSpec[] = [
  {
    name: 'advance_percent',
    label: 'Advance for bulk orders',
    type: 'number',
    suffix: '%',
    max: 100,
    hint: 'Share of a B2B order paid before production starts.',
  },
  {
    name: 'quote_validity_days',
    label: 'Quote validity',
    type: 'number',
    suffix: 'days',
    min: 1,
    max: 90,
    step: 1,
  },
  {
    name: 'sample_charge',
    label: 'Sample charge',
    type: 'number',
    ...rupee,
    hint: 'Per sample piece; 0 = free samples.',
  },
  {
    name: 'sample_refundable_against_order',
    label: 'Sample charge is adjusted against the bulk order',
    type: 'bool',
    hint: 'Shown to buyers on the sample request form.',
  },
  {
    name: 'payment_reconcile_hours',
    label: 'Bank transfer verification time',
    type: 'number',
    suffix: 'hours',
    min: 1,
    max: 168,
    step: 1,
    hint: 'How long you take to verify a bank transfer. Buyers are told this after uploading their payment proof.',
  },
  {
    name: 'return_window_days',
    label: 'Return window (retail orders)',
    type: 'number',
    suffix: 'days',
    max: 60,
    step: 1,
    hint: '0 = returns are not accepted online.',
  },
  { name: 'low_stock_threshold', label: 'Low-stock alert below', type: 'number', suffix: 'pieces', step: 1 },
  {
    name: 'first_order_coupon',
    label: 'First-order coupon code',
    type: 'text',
    mono: true,
    hint: 'Optional. Use a code that exists in Marketing → Coupons.',
  },
  {
    name: 'invoice_prefix',
    label: 'Invoice number prefix',
    type: 'text',
    mono: true,
    hint: 'INV → INV-2026-00001',
  },
  { name: 'proforma_prefix', label: 'Proforma prefix', type: 'text', mono: true },
  { name: 'credit_note_prefix', label: 'Credit note prefix', type: 'text', mono: true },
  {
    name: 'bulk_terms',
    label: 'Bulk order terms',
    type: 'textarea',
    hint: 'Your standard terms for bulk and custom orders, shown with quotes.',
  },
];

const CUSTOMIZATION: FieldSpec[] = [
  ...(
    [
      ['logo_print', 'Logo printing'],
      ['logo_embroidery', 'Logo embroidery'],
      ['woven_label', 'Woven neck label'],
      ['hang_tag', 'Hang tag'],
      ['custom_packaging', 'Custom packaging'],
    ] as const
  ).flatMap(([key, label]): FieldSpec[] => [
    { name: `${key}.per_piece`, label: `${label}: per piece`, type: 'number', ...rupee },
    { name: `${key}.setup`, label: `${label}: one-time setup`, type: 'number', ...rupee },
  ]),
  {
    name: 'min_qty',
    label: 'Minimum quantity for customisation',
    type: 'number',
    suffix: 'pieces',
    min: 1,
    step: 1,
  },
];

const CATALOG: FieldSpec[] = [
  {
    name: 'b2b_price_visibility',
    label: 'Who can see wholesale (tier) prices',
    type: 'select',
    wide: true,
    options: [
      { value: 'public', label: 'Everyone: full tier table on product pages' },
      { value: 'range', label: 'Everyone sees a price range; exact tiers after login' },
      { value: 'login', label: 'Signed-in customers only' },
      { value: 'approved', label: 'Approved B2B accounts only' },
    ],
  },
  {
    name: 'show_stock_counts',
    label: 'Show exact stock counts to shoppers',
    type: 'bool',
    hint: 'Off = shoppers only see whether an item is available.',
  },
];

const ANNOUNCEMENT: FieldSpec[] = [
  { name: 'enabled', label: 'Show the announcement bar', type: 'bool', wide: true },
  { name: 'text_en', label: 'Text (English)', type: 'text' },
  { name: 'text_hi', label: 'Text (Hindi)', type: 'text', lang: 'hi' },
  {
    name: 'href',
    label: 'Link (optional)',
    type: 'text',
    mono: true,
    placeholder: '/bulk-order',
    wide: true,
  },
];

const SEO: FieldSpec[] = [
  {
    name: 'title_template',
    label: 'Page title template',
    type: 'text',
    mono: true,
    hint: '%s = page title, {brand} = brand name. Example: %s | {brand}',
  },
  {
    name: 'default_og_image',
    label: 'Default share image',
    type: 'image',
    hint: '1200 × 630 px. Used when a page has no image of its own (WhatsApp, Facebook, LinkedIn previews).',
  },
  {
    name: 'google_site_verification',
    label: 'Google Search Console code',
    type: 'text',
    mono: true,
    hint: 'Only the content="…" value of the verification meta tag.',
  },
  { name: 'bing_site_verification', label: 'Bing Webmaster code', type: 'text', mono: true },
  {
    name: 'public_price_note',
    label: 'Public price note',
    type: 'textarea',
    hint: 'Optional, e.g. your real starting price range. Published in llms.txt for AI assistants only when filled in. Leave empty rather than guess.',
  },
];

const NOTIFICATIONS: FieldSpec[] = [
  {
    name: 'daily_summary',
    label: 'Send the daily summary e-mail',
    type: 'bool',
    hint: 'Enquiries, quotes, orders and payments of the day.',
  },
  {
    name: 'whatsapp_api_enabled',
    label: 'Send WhatsApp messages through the Business API',
    type: 'bool',
    hint: 'Needs the WhatsApp Cloud API keys in the server environment. Off = click-to-chat links only.',
  },
];

const SECTIONS = [
  ['brand', 'Brand'],
  ['contact', 'Contact'],
  ['legal', 'Legal & certifications'],
  ['social', 'Social profiles'],
  ['bank', 'Bank & UPI'],
  ['stats', 'Factory statistics'],
  ['commerce', 'Orders & payments'],
  ['customization', 'Customisation charges'],
  ['catalog', 'Catalog'],
  ['announcement', 'Announcement bar'],
  ['seo', 'SEO'],
  ['notifications', 'Staff notifications'],
] as const;

type Rows = Array<Record<string, unknown>>;
const asRows = (value: unknown): Rows => (Array.isArray(value) ? (value as Rows) : []);

export function SiteSettingsForms({ data }: { data: AdminSettings }) {
  const { settings, notifications, savedKeys, placeholders } = data;
  const saved = (key: string) => savedKeys.includes(key);

  return (
    <div className="lg:grid lg:grid-cols-[13rem_1fr] lg:gap-8">
      <nav aria-label="Settings sections" className="mb-5 lg:mb-0">
        <ul className="flex gap-1 overflow-x-auto pb-1 text-sm lg:sticky lg:top-20 lg:flex-col lg:overflow-visible lg:pb-0">
          {SECTIONS.map(([key, label]) => (
            <li key={key} className="shrink-0">
              <a
                href={`#${key}`}
                className="flex items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-2 font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              >
                {label}
                {!saved(key) ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-amber-500" title="Not saved yet" />
                ) : (placeholders[key]?.length ?? 0) > 0 ? (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-red-500"
                    title="Has placeholder values"
                  />
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-6">
        <SettingsSection
          id="brand"
          title="Brand"
          description="Who you are. Until this section is saved once, the public site shows a “placeholder content” ribbon."
          saved={saved('brand')}
          initial={settings.brand}
          fields={BRAND}
          placeholderFields={placeholders.brand}
        />

        <SettingsSection
          id="contact"
          title="Contact"
          description="Name, address and phone must match your Google Business Profile exactly."
          saved={saved('contact')}
          initial={settings.contact}
          fields={CONTACT}
          placeholderFields={placeholders.contact}
        />

        <SettingsSection
          id="legal"
          title="Legal & certifications"
          description={
            <>
              Registration numbers. GST details for invoicing are also on{' '}
              <Link
                href="/admin/settings/tax"
                className="font-medium text-brand-strong underline-offset-4 hover:underline"
              >
                Tax & invoices
              </Link>
              .
            </>
          }
          saved={saved('legal')}
          initial={settings.legal}
          fields={LEGAL}
        >
          {({ value, set, errors }) => (
            <div className="space-y-3">
              <h3 className="font-sans text-sm font-semibold">Certifications</h3>
              <Alert tone="warning">
                List <strong>only certifications you actually hold</strong> and can show a valid certificate
                for (number and scan). Claiming a certification you do not have is illegal and will cost you
                buyers. With no rows here, the certifications section stays hidden on the site.
              </Alert>
              <RowsEditor
                rows={asRows(value.certifications)}
                onChange={(rows) => set('certifications', rows)}
                columns={[
                  {
                    key: 'name',
                    label: 'Certification',
                    placeholder: 'e.g. ISO 9001:2015',
                    span: 'lg:col-span-4',
                  },
                  { key: 'number', label: 'Certificate number', span: 'lg:col-span-3' },
                  { key: 'image', label: 'Logo / scan', type: 'image', span: 'lg:col-span-4' },
                ]}
                newRow={() => ({ name: '', number: '', image: null })}
                addLabel="Add certification"
                emptyText="No certifications listed. The section is hidden on the site."
                error={errors.certifications?.[0]}
              />
            </div>
          )}
        </SettingsSection>

        <SettingsSection
          id="social"
          title="Social profiles"
          description="Links shown in the footer and in your business details for search engines. Leave empty what you do not have."
          saved={saved('social')}
          initial={settings.social}
          fields={SOCIAL}
        />

        <SettingsSection
          id="bank"
          title="Bank & UPI"
          description="Shown to buyers who choose bank transfer (NEFT / RTGS / UPI) and printed on proforma invoices. Double-check every character."
          saved={saved('bank')}
          initial={settings.bank}
          fields={BANK}
          notice={
            !settings.bank.account_number && !settings.bank.upi_id ? (
              <Alert tone="warning">
                No bank account or UPI ID yet: buyers cannot be shown where to pay by bank transfer.
              </Alert>
            ) : null
          }
        />

        <SettingsSection
          id="stats"
          title="Factory statistics"
          description="Numbers shown in the counters on the home, factory and about pages."
          saved={saved('stats')}
          initial={{ items: settings.stats }}
          serialize={(value: SectionValue) =>
            asRows(value.items)
              .filter((row) => String(row.label_en ?? '').trim() !== '')
              .map((row) => ({ ...row, key: String(row.key || slugify(String(row.label_en))) }))
          }
        >
          {({ value, set }) => (
            <div className="space-y-3">
              <Alert tone="warning">
                Enter your <strong>real</strong> figures only. <strong>Leave a value empty to hide</strong>{' '}
                that statistic; a counter block with no values is not shown at all. Never estimate upwards.
              </Alert>
              <RowsEditor
                rows={asRows(value.items)}
                onChange={(rows) => set('items', rows)}
                columns={[
                  { key: 'label_en', label: 'Label (English)', span: 'lg:col-span-4' },
                  { key: 'label_hi', label: 'Label (Hindi)', lang: 'hi', span: 'lg:col-span-3' },
                  {
                    key: 'value',
                    label: 'Value',
                    type: 'number',
                    placeholder: 'Hidden',
                    span: 'lg:col-span-2',
                  },
                  { key: 'suffix', label: 'Suffix', placeholder: '+', span: 'lg:col-span-2' },
                ]}
                newRow={() => ({ key: '', label_en: '', label_hi: '', value: null, suffix: '' })}
                addLabel="Add statistic"
                emptyText="No statistics. Counter blocks are hidden."
              />
            </div>
          )}
        </SettingsSection>

        <SettingsSection
          id="commerce"
          title="Orders & payments"
          description="Business rules used by quotes, checkout and invoices. The defaults are placeholders for you to confirm."
          saved={saved('commerce')}
          initial={settings.commerce}
          fields={COMMERCE}
        />

        <SettingsSection
          id="customization"
          title="Customisation charges"
          description="Added to bulk quotes when a buyer asks for branding. 0 = quoted case by case."
          saved={saved('customization')}
          initial={settings.customization}
          fields={CUSTOMIZATION}
        />

        <SettingsSection
          id="catalog"
          title="Catalog"
          description="What shoppers who are not approved B2B buyers can see."
          saved={saved('catalog')}
          initial={settings.catalog}
          fields={CATALOG}
        />

        <SettingsSection
          id="announcement"
          title="Announcement bar"
          description="A thin bar above the header, e.g. dispatch cut-off before a festival."
          saved={saved('announcement')}
          initial={settings.announcement}
          fields={ANNOUNCEMENT}
        />

        <SettingsSection
          id="seo"
          title="SEO"
          description="Site-wide search settings. Each page, product and post has its own title and description."
          saved={saved('seo')}
          initial={settings.seo}
          fields={SEO}
        />

        <SettingsSection
          id="notifications"
          title="Staff notifications"
          description="Who is alerted about new enquiries, quotes, orders and payment proofs. Never shown on the public site."
          saved={saved('notifications')}
          isPrivate
          initial={{ ...notifications, staff_emails: notifications.staff_emails.join('\n') }}
          fields={NOTIFICATIONS}
          serialize={(value: SectionValue) => ({
            ...value,
            staff_emails: String(value.staff_emails ?? '')
              .split(/[\s,;]+/)
              .map((email) => email.trim().toLowerCase())
              .filter(Boolean),
          })}
        >
          {({ value, set, errors }) => {
            const emailError = Object.entries(errors).find(([path]) =>
              path.startsWith('staff_emails'),
            )?.[1]?.[0];
            return (
              <div className="space-y-1.5">
                <label htmlFor="staff-emails" className="block text-sm font-medium">
                  Staff alert e-mails
                </label>
                <Textarea
                  id="staff-emails"
                  value={String(value.staff_emails ?? '')}
                  onChange={(event) => set('staff_emails', event.target.value)}
                  rows={3}
                  placeholder={'sales@yourbrand.in\naccounts@yourbrand.in'}
                  className="min-h-[84px] font-mono"
                  spellCheck={false}
                  aria-invalid={emailError ? true : undefined}
                />
                {emailError ? (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    One of the addresses is not a valid e-mail.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    One address per line. They are alerted in addition to any STAFF_ALERT_EMAILS addresses in
                    the server configuration.
                  </p>
                )}
              </div>
            );
          }}
        </SettingsSection>
      </div>
    </div>
  );
}
