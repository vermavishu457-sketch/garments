'use server';

import { getTranslations } from 'next-intl/server';
import { publicAction } from '@/lib/actions';
import { getSessionUser } from '@/lib/auth/session';
import { getCartView } from '@/lib/cart/service';
import { getProduct, listProducts, type ProductDetailView } from '@/lib/data/catalog';
import { isLocale, type Locale } from '@/lib/i18n/routing';
import { notify } from '@/lib/notifications';
import { checkBot } from '@/lib/security/bot';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { storeFile, validateUpload } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Json } from '@/types/database';
import {
  BUSINESS_TYPES,
  MAX_RFQ_FILE_BYTES,
  cellKey,
  rfqSchema,
  todayIST,
  type BusinessType,
  type QuoteFile,
  type RfqPrefillItem,
  type RfqProduct,
  type RfqProductSuggestion,
} from './schema';

/* =============================================================================
   RFQ form (quote-form block) – public server actions.
   The /bulk-order page is static, so everything personal (signed-in contact
   details, the bulk cart, ?product= prefill) is fetched by the client wizard
   through these actions after hydration.
   ============================================================================= */

const toLocale = (value: unknown): Locale => (isLocale(value) ? value : 'en');

function toRfqProduct(product: ProductDetailView): RfqProduct {
  const colors = new Map<string, string | null>();
  const sizes: string[] = [];
  const combos: string[] = [];
  for (const variant of product.variants) {
    const color = variant.color ?? '';
    const size = variant.size ?? '';
    if (!colors.has(color)) colors.set(color, variant.color_hex);
    if (!sizes.includes(size)) sizes.push(size);
    combos.push(cellKey(color, size));
  }
  // Made-to-order styles without variants yet: fall back to the product's colour / size facets.
  if (colors.size === 0) for (const color of product.colors) colors.set(color, null);
  if (sizes.length === 0) sizes.push(...product.sizes);
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    category: product.categoryName,
    image: product.image?.url ?? null,
    moq: product.moq,
    leadTimeDays: product.leadTimeDays || null,
    customizationAvailable: product.customizationAvailable,
    colors: (colors.size > 0 ? [...colors.entries()] : [['', null] as [string, string | null]]).map(
      ([name, hex]) => ({ name, hex }),
    ),
    sizes: sizes.length > 0 ? sizes : [''],
    combos,
  };
}

/** Product picker: empty query → featured bulk products, otherwise a name / fabric search. */
export async function searchRfqProductsAction(
  query: string,
  locale: string,
): Promise<RfqProductSuggestion[]> {
  try {
    const limited = await rateLimit('rfq-search', LIMITS.search);
    if (!limited.ok) return [];
    const q = String(query ?? '')
      .trim()
      .slice(0, 80);
    const list = await listProducts({ q: q || undefined, channel: 'b2b', pageSize: 8 }, toLocale(locale));
    return list.items.map((item) => ({
      id: item.id,
      slug: item.slug,
      name: item.name,
      category: item.categoryName,
      image: item.image?.url ?? null,
      moq: item.moq,
    }));
  } catch (error) {
    console.error('[rfq] product search failed', error);
    return [];
  }
}

/** Full product (colours, sizes, MOQ) for the size-colour matrix. */
export async function loadRfqProductAction(slug: string, locale: string): Promise<RfqProduct | null> {
  try {
    if (!/^[a-z0-9-]{1,160}$/.test(String(slug))) return null;
    const product = await getProduct(slug, toLocale(locale));
    return product ? toRfqProduct(product) : null;
  } catch (error) {
    console.error('[rfq] product load failed', error);
    return null;
  }
}

export type RfqContext = {
  contact: {
    contact_name: string;
    contact_phone: string;
    contact_email: string;
    business_name: string;
    business_type: BusinessType | '';
    gst_number: string;
    city: string;
    state: string;
  } | null;
  items: RfqPrefillItem[];
};

/**
 * One round trip when the wizard mounts: the signed-in buyer's details plus the
 * products to start with (`?product=<slug>` and / or `?from=cart` = the bulk cart).
 */
export async function loadRfqContextAction(input: {
  productSlug?: string | null;
  fromCart?: boolean;
  locale: string;
}): Promise<RfqContext> {
  const locale = toLocale(input.locale);
  const context: RfqContext = { contact: null, items: [] };

  try {
    const user = await getSessionUser();
    if (user) {
      const p = user.profile;
      context.contact = {
        contact_name: p.full_name ?? '',
        contact_phone: (p.phone ?? user.phone ?? '').replace(/\D/g, '').slice(-10),
        contact_email: p.email ?? user.email ?? '',
        business_name: p.business_name ?? '',
        business_type: p.business_type ?? '',
        gst_number: p.gst_number ?? '',
        city: p.city ?? '',
        state: p.state ?? '',
      };
    }
  } catch {
    // not signed in / demo mode → empty form
  }

  try {
    if (input.fromCart) {
      const cart = await getCartView('bulk');
      const bySlug = new Map<string, typeof cart.lines>();
      for (const line of cart.lines) {
        const slug = line.href.split('?')[0]?.split('/').filter(Boolean).pop() ?? '';
        if (slug) bySlug.set(slug, [...(bySlug.get(slug) ?? []), line]);
      }
      for (const [slug, lines] of bySlug) {
        const detail = await getProduct(slug, locale);
        if (!detail) continue;
        const product = toRfqProduct(detail);
        const quantities: Record<string, number> = {};
        for (const line of lines) {
          const variant = detail.variants.find((v) => v.id === line.variantId);
          // "Black / L" is the documented label format when the variant is no longer active
          const [labelColor = '', labelSize = ''] = line.variantLabel.split('/').map((part) => part.trim());
          const key = cellKey(variant?.color ?? labelColor, variant?.size ?? labelSize);
          quantities[key] = (quantities[key] ?? 0) + line.qty;
        }
        context.items.push({ product, quantities });
      }
    }
    const slug = input.productSlug;
    if (slug && /^[a-z0-9-]{1,160}$/.test(slug) && !context.items.some((i) => i.product.slug === slug)) {
      const detail = await getProduct(slug, locale);
      if (detail) context.items.push({ product: toRfqProduct(detail), quantities: {} });
    }
  } catch (error) {
    console.error('[rfq] prefill failed', error);
  }
  return context;
}

/**
 * Upload one logo / design / tech-pack file to the PRIVATE `quote-files` bucket.
 * FormData: file, upload_id (random id generated by the wizard; files live under rfq/<upload_id>/), locale
 */
export async function uploadQuoteFileAction(formData: FormData): Promise<ActionResult<QuoteFile>> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('rfq-upload', LIMITS.upload);
    if (!limited.ok) return fail(t('rateLimited'));

    const uploadId = String(formData.get('upload_id') ?? '');
    if (!/^[a-z0-9]{16,40}$/.test(uploadId)) return fail(t('uploadFailed'));
    const file = formData.get('file');
    if (!(file instanceof File)) return fail(t('uploadFailed'));
    if (file.size > MAX_RFQ_FILE_BYTES) return fail(t('fileTooLarge'));

    // size + magic-byte check; the stored name is random, the original name is only a label
    const checked = await validateUpload(file, 'quote-files');
    if (!checked.ok) return fail(t('fileType'));
    try {
      const { path } = await storeFile('quote-files', `rfq/${uploadId}`, checked.file);
      return ok({
        path,
        name: checked.file.originalName || `file.${checked.file.ext}`,
        size: checked.file.size,
        mime: checked.file.mime,
      });
    } catch (error) {
      console.error('[rfq] upload failed', error);
      return fail(t('uploadFailed'));
    }
  });
}

export type RfqSubmitted = {
  quoteNumber: string;
  /** signed-in buyers continue in their account */
  quoteId: string | null;
  /** guests get a private link /quote/<accessToken> */
  accessToken: string | null;
};

/** Save the request for quotation and alert the sales team. Guests allowed. */
export async function submitQuoteRequestAction(input: unknown): Promise<ActionResult<RfqSubmitted>> {
  const rawLocale =
    typeof input === 'object' && input !== null ? (input as { locale?: unknown }).locale : 'en';
  const t = await getTranslations({ locale: toLocale(rawLocale), namespace: 'b2b.errors' });

  return publicAction(async () => {
    const limited = await rateLimit('quote', LIMITS.quote);
    if (!limited.ok) return fail(t('rateLimited'));

    const parsed = rfqSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field && !fieldErrors[field])
          fieldErrors[field] = [t.has(`field.${field}`) ? t(`field.${field}`) : t('check')];
      }
      return fail(t('check'), fieldErrors);
    }
    const data = parsed.data;

    const bot = await checkBot({
      honeypot: data.company_website,
      startedAt: data.form_started_at,
      turnstileToken: data.turnstile_token,
    });
    if (!bot.ok) return fail(t('bot'));

    if (data.required_by_date && data.required_by_date <= todayIST()) {
      return fail(t('check'), { required_by_date: [t('field.required_by_date')] });
    }
    // Only files this wizard session uploaded (see uploadQuoteFileAction) may be attached.
    const prefix = `rfq/${data.upload_id}/`;
    if (data.files.some((file) => !file.path.startsWith(prefix) || file.path.includes('..'))) {
      return fail(t('uploadFailed'));
    }

    const supabase = createAdminClient();
    const user = await getSessionUser().catch(() => null);

    // Never trust product names from the browser: take them from the catalog (English, for the sales team).
    const ids = [
      ...new Set(data.items.map((item) => item.product_id).filter((id): id is string => Boolean(id))),
    ];
    const { data: products } = ids.length
      ? await supabase.from('products').select('id, name_en, slug').in('id', ids)
      : { data: [] };
    const known = new Map((products ?? []).map((p) => [p.id, p]));

    const items = data.items.map((item) => {
      const product = item.product_id ? known.get(item.product_id) : undefined;
      return {
        product_id: product?.id ?? null,
        product_name: product?.name_en ?? item.product_name,
        product_slug: product?.slug ?? null,
        matrix: item.matrix,
        total_qty: item.matrix.reduce((sum, cell) => sum + cell.qty, 0),
        // one customization brief for the whole request, stored per item (documented jsonb shape)
        customization: data.customization,
      };
    });

    const { data: quoteNumber, error: numberError } = await supabase.rpc('next_number', {
      p_series: 'quote',
      p_prefix: 'QT',
    });
    if (numberError || !quoteNumber) {
      console.error('[rfq] next_number failed', numberError);
      return fail(t('saveFailed'));
    }

    const { data: quote, error } = await supabase
      .from('quotes')
      .insert({
        quote_number: quoteNumber,
        user_id: user?.id ?? null,
        contact_name: data.contact_name,
        contact_email: data.contact_email ?? null,
        contact_phone: data.contact_phone,
        business_name: data.business_name ?? null,
        business_type:
          data.business_type && BUSINESS_TYPES.includes(data.business_type) ? data.business_type : null,
        gst_number: data.gst_number ?? null,
        city: data.city,
        state: data.state,
        items: items as unknown as Json,
        target_price: data.target_price ?? null,
        required_by_date: data.required_by_date ?? null,
        files: data.files as unknown as Json,
        customer_notes: data.notes || null,
        source: data.source || null,
        utm: data.utm as Json,
        language: data.locale,
      })
      .select('id, quote_number, access_token')
      .single();
    if (error || !quote) {
      console.error('[rfq] insert failed', error);
      return fail(t('saveFailed'));
    }

    await notify({ type: 'quote.received', quoteId: quote.id });
    return ok({
      quoteNumber: quote.quote_number,
      quoteId: user ? quote.id : null,
      accessToken: user ? null : quote.access_token,
    });
  });
}
