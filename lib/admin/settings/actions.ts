'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import {
  PRIVATE_SETTINGS_SCHEMAS,
  SETTINGS_SCHEMAS,
  shippingSettingsSchema,
  type PrivateSettingsKey,
  type SettingsKey,
} from '@/lib/data/settings-schema';
import { STATE_NAMES, guessStateFromPincode, isIndianState } from '@/lib/india/states';
import { quoteShipping, type ShippingQuote, type ShippingZone } from '@/lib/shipping/rules';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, isRecord, ok, type ActionResult } from '@/lib/utils';
import { PAN_REGEX, PINCODE_REGEX, validateGstin } from '@/lib/validation/india';
import type { Json } from '@/types/database';

type FieldErrors = Record<string, string>;

const isHttps = (value: unknown) => typeof value === 'string' && /^https:\/\//i.test(value);
const PREFIX_REGEX = /^[A-Z0-9]{1,8}$/;

function checkPrefixes(value: Record<string, unknown>, errors: FieldErrors): void {
  for (const field of ['invoice_prefix', 'proforma_prefix', 'credit_note_prefix']) {
    if (!PREFIX_REGEX.test(String(value[field] ?? ''))) {
      errors[field] = 'Use 1–8 capital letters or digits (e.g. INV)';
    }
  }
}

/**
 * Admin-side checks on top of the storage schemas in lib/data/settings-schema.ts.
 * The schemas stay lenient so a half-configured site still renders; these stop
 * obviously wrong values (bad GSTIN, non-Indian state …) from being saved.
 */
const CHECKS: Partial<
  Record<SettingsKey | PrivateSettingsKey, (value: Record<string, unknown>) => FieldErrors>
> = {
  brand: (v) => {
    const errors: FieldErrors = {};
    if (!String(v.name ?? '').trim()) errors.name = 'Enter the brand name';
    if (v.state && !isIndianState(String(v.state))) errors.state = 'Select a state';
    return errors;
  },
  contact: (v) => {
    const errors: FieldErrors = {};
    if (v.state && !isIndianState(String(v.state))) errors.state = 'Select a state';
    if (v.pincode && !PINCODE_REGEX.test(String(v.pincode)))
      errors.pincode = 'Enter a valid 6-digit PIN code';
    for (const field of ['email', 'support_email']) {
      if (v[field] && !z.string().email().safeParse(v[field]).success)
        errors[field] = 'Enter a valid e-mail address';
    }
    if (v.map_embed_url && !String(v.map_embed_url).startsWith('https://www.google.com/maps/embed')) {
      errors.map_embed_url =
        'Paste the src of Google Maps → Share → Embed a map (starts with https://www.google.com/maps/embed)';
    }
    if (typeof v.latitude === 'number' && Math.abs(v.latitude) > 90)
      errors.latitude = 'Latitude is between -90 and 90';
    if (typeof v.longitude === 'number' && Math.abs(v.longitude) > 180) {
      errors.longitude = 'Longitude is between -180 and 180';
    }
    return errors;
  },
  legal: (v) => {
    const errors: FieldErrors = {};
    if (v.gstin && !validateGstin(String(v.gstin)).valid) errors.gstin = 'Enter a valid 15-character GSTIN';
    if (v.pan && !PAN_REGEX.test(String(v.pan))) errors.pan = 'Enter a valid 10-character PAN';
    const certifications = Array.isArray(v.certifications) ? v.certifications : [];
    if (certifications.some((c) => !isRecord(c) || !String(c.name ?? '').trim())) {
      errors.certifications = 'Every certification needs a name (remove empty rows)';
    }
    return errors;
  },
  social: (v) => {
    const errors: FieldErrors = {};
    for (const [field, url] of Object.entries(v)) {
      if (url && !isHttps(url)) errors[field] = 'Enter the full address starting with https://';
    }
    return errors;
  },
  bank: (v) => {
    const errors: FieldErrors = {};
    if (v.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(v.ifsc)))
      errors.ifsc = 'Enter a valid 11-character IFSC';
    if (v.upi_id && !/^[\w.-]{2,}@[a-zA-Z][\w]{1,}$/.test(String(v.upi_id))) {
      errors.upi_id = 'Enter a valid UPI ID (name@bank)';
    }
    if (v.account_number && !/^[0-9]{6,20}$/.test(String(v.account_number))) {
      errors.account_number = 'Enter the account number (digits only)';
    }
    return errors;
  },
  commerce: (v) => {
    const errors: FieldErrors = {};
    checkPrefixes(v, errors);
    return errors;
  },
  shipping: (v) => {
    const errors: FieldErrors = {};
    if (Number(v.default_eta_max_days) < Number(v.default_eta_min_days)) {
      errors.default_eta_max_days = 'Must be at least the minimum';
    }
    return errors;
  },
  announcement: (v) => {
    const errors: FieldErrors = {};
    if (v.enabled && !String(v.text_en ?? '').trim()) errors.text_en = 'Enter the announcement text';
    if (v.href && !/^(\/(?!\/)|https:\/\/)/.test(String(v.href))) {
      errors.href = 'Start with / for a page on this site, or https://';
    }
    return errors;
  },
  seo: (v) => {
    const errors: FieldErrors = {};
    if (!String(v.title_template ?? '').includes('%s')) {
      errors.title_template = 'Keep %s in the template: it is replaced by the page title';
    }
    return errors;
  },
};

/** Upper-case the identifiers people type in mixed case before validating. */
function normalise(key: string, value: unknown): unknown {
  if (!isRecord(value)) return value;
  const upper = (field: string) =>
    typeof value[field] === 'string' ? { [field]: (value[field] as string).trim().toUpperCase() } : {};
  if (key === 'legal')
    return { ...value, ...upper('gstin'), ...upper('pan'), ...upper('cin'), ...upper('udyam') };
  if (key === 'bank') return { ...value, ...upper('ifsc') };
  if (key === 'commerce') {
    return {
      ...value,
      ...upper('invoice_prefix'),
      ...upper('proforma_prefix'),
      ...upper('credit_note_prefix'),
    };
  }
  return value;
}

function toFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_';
    (out[path] ??= []).push(issue.message);
  }
  return out;
}

/**
 * Save ONE settings section (one `site_settings` row). `key` picks the schema;
 * public sections are stored with is_public = true, `notifications` with false.
 */
export async function saveSettingsAction(key: string, value: unknown): Promise<ActionResult> {
  return staffAction('settings', async (user) => {
    const isPublic = key in SETTINGS_SCHEMAS;
    const schema = isPublic
      ? SETTINGS_SCHEMAS[key as SettingsKey]
      : key in PRIVATE_SETTINGS_SCHEMAS
        ? PRIVATE_SETTINGS_SCHEMAS[key as PrivateSettingsKey]
        : null;
    if (!schema) return fail('Unknown settings section.');

    const parsed = schema.safeParse(normalise(key, value));
    if (!parsed.success) return fail('Please check the highlighted fields.', toFieldErrors(parsed.error));
    const data: unknown = parsed.data;

    const check = CHECKS[key as SettingsKey | PrivateSettingsKey];
    if (check && isRecord(data)) {
      const errors = check(data);
      if (Object.keys(errors).length > 0) {
        return fail(
          'Please check the highlighted fields.',
          Object.fromEntries(Object.entries(errors).map(([field, message]) => [field, [message]])),
        );
      }
    }

    const supabase = createAdminClient();
    const { data: before } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    const { error } = await supabase
      .from('site_settings')
      .upsert({ key, value: data as Json, is_public: isPublic, updated_by: user.id }, { onConflict: 'key' });
    if (error) return fail('Could not save these settings.');

    // The audit trail records WHICH fields changed, not their values (bank details, e-mail lists).
    const previous = isRecord(before?.value) ? before.value : {};
    const changed = isRecord(data)
      ? Object.keys(data).filter((field) => JSON.stringify(data[field]) !== JSON.stringify(previous[field]))
      : [];
    await audit(user, 'settings.update', {
      entityType: 'site_settings',
      entityId: key,
      summary: `Updated ${key} settings${changed.length > 0 ? `: ${changed.join(', ')}` : ''}`,
    });
    invalidate(CACHE_TAGS.settings, ...(key === 'shipping' ? [CACHE_TAGS.shipping] : []));
    return ok(undefined, 'Settings saved');
  });
}

/* ---- tax & invoice identity ------------------------------------------------------- */

const taxSchema = z.object({
  legal_name: z.string().trim().min(2, 'Enter the legal name printed on invoices').max(160),
  state: z.string().trim().refine(isIndianState, 'Select the state of your GST registration'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || validateGstin(value).valid, 'Enter a valid 15-character GSTIN'),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || PAN_REGEX.test(value), 'Enter a valid 10-character PAN'),
  invoice_prefix: z.string().trim().toUpperCase().regex(PREFIX_REGEX, 'Use 1–8 capital letters or digits'),
  proforma_prefix: z.string().trim().toUpperCase().regex(PREFIX_REGEX, 'Use 1–8 capital letters or digits'),
  credit_note_prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(PREFIX_REGEX, 'Use 1–8 capital letters or digits'),
});

/**
 * The tax screen edits fields that live in three sections (brand.legal_name + state,
 * legal.gstin + pan, commerce.*_prefix). Each row is merged, re-validated with its
 * schema and saved, so nothing else in those sections is touched.
 */
export async function saveTaxSettings(formData: FormData): Promise<ActionResult> {
  return staffAction('settings', async (user) => {
    const input = parseInput(taxSchema, formData);
    if (!input.ok) return input.error;
    const tax = input.data;

    const gst = tax.gstin ? validateGstin(tax.gstin) : null;
    if (gst?.valid && gst.stateName && gst.stateName !== tax.state) {
      return fail('Please check the highlighted fields.', {
        state: [`This GSTIN is registered in ${gst.stateName}. The state must match.`],
      });
    }
    if (gst?.valid && tax.pan && gst.pan !== tax.pan) {
      return fail('Please check the highlighted fields.', {
        pan: ['The PAN does not match characters 3–12 of the GSTIN'],
      });
    }

    const supabase = createAdminClient();
    const { data: rows } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', ['brand', 'legal', 'commerce']);
    const current = (key: string) => {
      const value = rows?.find((row) => row.key === key)?.value;
      return isRecord(value) ? value : null;
    };
    // Saving the brand row is what removes the public "placeholder content" ribbon,
    // so it must not be created here with a sample brand name.
    if (!current('brand')) {
      return fail('Save your brand details first (Site settings → Brand), then come back to this screen.');
    }

    const next = {
      brand: SETTINGS_SCHEMAS.brand.parse({
        ...current('brand'),
        legal_name: tax.legal_name,
        state: tax.state,
      }),
      legal: SETTINGS_SCHEMAS.legal.parse({ ...current('legal'), gstin: tax.gstin, pan: tax.pan }),
      commerce: SETTINGS_SCHEMAS.commerce.parse({
        ...current('commerce'),
        invoice_prefix: tax.invoice_prefix,
        proforma_prefix: tax.proforma_prefix,
        credit_note_prefix: tax.credit_note_prefix,
      }),
    };
    const { error } = await supabase.from('site_settings').upsert(
      Object.entries(next).map(([key, value]) => ({
        key,
        value: value as Json,
        is_public: true,
        updated_by: user.id,
      })),
      { onConflict: 'key' },
    );
    if (error) return fail('Could not save the tax settings.');

    await audit(user, 'settings.update', {
      entityType: 'site_settings',
      entityId: 'tax',
      summary: `Updated tax & invoice settings (GSTIN ${tax.gstin || 'not set'}, state ${tax.state}, prefixes ${tax.invoice_prefix}/${tax.proforma_prefix}/${tax.credit_note_prefix})`,
    });
    invalidate(CACHE_TAGS.settings);
    return ok(undefined, 'Tax settings saved');
  });
}

/* ---- shipping zones ---------------------------------------------------------------- */

const money = z.coerce.number().min(0, 'Cannot be negative').max(100_000);
const zoneSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(2, 'Enter a zone name').max(60),
    states: z.array(z.string()).max(40),
    base_rate: money,
    per_500g_rate: money,
    free_above: z.preprocess(
      (value) => (value === '' || value === undefined ? null : value),
      z.coerce.number().min(0).nullable(),
    ),
    cod_available: z.boolean(),
    eta_min_days: z.coerce.number().int().min(0).max(60),
    eta_max_days: z.coerce.number().int().min(0).max(90),
    is_active: z.boolean(),
  })
  .superRefine((zone, ctx) => {
    if (zone.eta_max_days < zone.eta_min_days) {
      ctx.addIssue({ code: 'custom', path: ['eta_max_days'], message: 'Must be at least the minimum' });
    }
    if (zone.states.some((state) => !STATE_NAMES.includes(state))) {
      ctx.addIssue({ code: 'custom', path: ['states'], message: 'Unknown state in the list' });
    }
  });

export async function saveShippingZone(input: unknown): Promise<ActionResult<{ id: string }>> {
  return staffAction('settings', async (user) => {
    const parsed = zoneSchema.safeParse(input);
    if (!parsed.success) return fail('Please check the highlighted fields.', toFieldErrors(parsed.error));
    const { id, ...zone } = parsed.data;
    zone.states = [...new Set(zone.states)].sort();
    const supabase = createAdminClient();

    // quoteShipping() uses the first zone that lists the buyer's state and the single
    // zone without states as "rest of India", so overlaps would make rates unpredictable.
    if (zone.is_active) {
      const { data: others } = await supabase
        .from('shipping_zones')
        .select('id, name, states')
        .eq('is_active', true);
      for (const other of (others ?? []).filter((row) => row.id !== id)) {
        if (zone.states.length === 0 && other.states.length === 0) {
          return fail(
            `“${other.name}” is already the rest-of-India zone (a zone with no states). Only one is allowed.`,
            {
              states: ['Select at least one state, or edit the existing rest-of-India zone'],
            },
          );
        }
        const overlap = zone.states.filter((state) => other.states.includes(state));
        if (overlap.length > 0) {
          return fail(
            `${overlap.join(', ')} already belong${overlap.length === 1 ? 's' : ''} to the zone “${other.name}”.`,
            {
              states: ['A state can be in one active zone only'],
            },
          );
        }
      }
    }

    let result;
    if (id) {
      result = await supabase.from('shipping_zones').update(zone).eq('id', id).select('id').maybeSingle();
    } else {
      const { data: last } = await supabase
        .from('shipping_zones')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      result = await supabase
        .from('shipping_zones')
        .insert({ ...zone, sort_order: (last?.sort_order ?? -1) + 1 })
        .select('id')
        .maybeSingle();
    }
    if (result.error || !result.data) return fail('Could not save the zone.');

    await audit(user, id ? 'shipping_zone.update' : 'shipping_zone.create', {
      entityType: 'shipping_zone',
      entityId: result.data.id,
      summary: `${zone.name}: ${zone.states.length === 0 ? 'rest of India' : `${zone.states.length} states`}, base ₹${zone.base_rate}`,
    });
    invalidate(CACHE_TAGS.shipping, CACHE_TAGS.settings);
    return ok({ id: result.data.id }, 'Zone saved');
  });
}

export async function deleteShippingZone(id: string): Promise<ActionResult> {
  return staffAction('settings', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid zone.');
    const supabase = createAdminClient();
    const { data: zone } = await supabase.from('shipping_zones').select('name').eq('id', id).maybeSingle();
    const { error } = await supabase.from('shipping_zones').delete().eq('id', id);
    if (error) return fail('Could not delete the zone.');
    await audit(user, 'shipping_zone.delete', {
      entityType: 'shipping_zone',
      entityId: id,
      summary: `Deleted zone ${zone?.name ?? id}`,
    });
    invalidate(CACHE_TAGS.shipping, CACHE_TAGS.settings);
    return ok(undefined, 'Zone deleted');
  });
}

/* ---- pincode rules ----------------------------------------------------------------- */

const pincodeRulesSchema = z
  .object({
    pincodes: z.string().max(60_000),
    cod_blocked: z.boolean(),
    delivery_blocked: z.boolean(),
    reason: z.string().trim().max(200),
  })
  .refine((value) => value.cod_blocked || value.delivery_blocked, 'Choose what to block for these PIN codes');

/** Bulk add / update: paste PIN codes separated by commas, spaces or new lines. */
export async function savePincodeRules(
  input: unknown,
): Promise<ActionResult<{ saved: number; invalid: string[] }>> {
  return staffAction('settings', async (user) => {
    const parsed = pincodeRulesSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Please check the values.');
    const tokens = parsed.data.pincodes.split(/[\s,;]+/).filter(Boolean);
    const valid = [...new Set(tokens.filter((token) => PINCODE_REGEX.test(token)))];
    const invalid = [...new Set(tokens.filter((token) => !PINCODE_REGEX.test(token)))].slice(0, 20);
    if (valid.length === 0) return fail('No valid 6-digit PIN codes found.');
    if (valid.length > 5000) return fail('Add at most 5000 PIN codes at a time.');

    const { error } = await createAdminClient()
      .from('pincode_rules')
      .upsert(
        valid.map((pincode) => ({
          pincode,
          cod_blocked: parsed.data.cod_blocked,
          delivery_blocked: parsed.data.delivery_blocked,
          reason: parsed.data.reason || null,
        })),
        { onConflict: 'pincode' },
      );
    if (error) return fail('Could not save the PIN code rules.');

    await audit(user, 'pincode_rule.save', {
      entityType: 'pincode_rule',
      summary: `${valid.length} PIN codes: ${[
        parsed.data.cod_blocked ? 'COD blocked' : '',
        parsed.data.delivery_blocked ? 'delivery blocked' : '',
      ]
        .filter(Boolean)
        .join(' + ')}${parsed.data.reason ? ` (${parsed.data.reason})` : ''}`,
    });
    invalidate(CACHE_TAGS.shipping);
    return ok(
      { saved: valid.length, invalid },
      `${valid.length} PIN code${valid.length === 1 ? '' : 's'} saved${invalid.length > 0 ? `, ${invalid.length} ignored` : ''}`,
    );
  });
}

export async function deletePincodeRule(pincode: string): Promise<ActionResult> {
  return staffAction('settings', async (user) => {
    if (!PINCODE_REGEX.test(pincode)) return fail('Invalid PIN code.');
    const { error } = await createAdminClient().from('pincode_rules').delete().eq('pincode', pincode);
    if (error) return fail('Could not remove the rule.');
    await audit(user, 'pincode_rule.delete', {
      entityType: 'pincode_rule',
      entityId: pincode,
      summary: `Removed the rule for PIN ${pincode}`,
    });
    invalidate(CACHE_TAGS.shipping);
    return ok(undefined, 'Rule removed');
  });
}

/* ---- calculator --------------------------------------------------------------------- */

const testSchema = z.object({
  pincode: z.string().trim().regex(PINCODE_REGEX, 'Enter a valid 6-digit PIN code'),
  state: z.string().trim().default(''),
  orderValue: z.coerce.number().min(0).max(100_000_000),
  weightGrams: z.coerce.number().min(0).max(5_000_000),
});

export type ShippingTestResult = {
  quote: ShippingQuote;
  state: string | null;
  stateGuessed: boolean;
  pincodeRule: { cod_blocked: boolean; delivery_blocked: boolean; reason: string | null } | null;
};

/** Runs the SAVED rules through the same quoteShipping() the cart and checkout use. */
export async function testShippingQuote(input: unknown): Promise<ActionResult<ShippingTestResult>> {
  return staffAction('settings', async () => {
    const parsed = testSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Please check the values.');
    const { pincode, orderValue, weightGrams } = parsed.data;
    const supabase = createAdminClient();
    const [{ data: settingsRow }, { data: zones }, { data: rule }] = await Promise.all([
      supabase.from('site_settings').select('value').eq('key', 'shipping').maybeSingle(),
      supabase.from('shipping_zones').select('*').order('sort_order'),
      supabase
        .from('pincode_rules')
        .select('cod_blocked, delivery_blocked, reason')
        .eq('pincode', pincode)
        .maybeSingle(),
    ]);
    const settings = shippingSettingsSchema.safeParse(settingsRow?.value ?? {});
    const chosen = parsed.data.state && isIndianState(parsed.data.state) ? parsed.data.state : null;
    const state = chosen ?? guessStateFromPincode(pincode);
    const quote = quoteShipping({
      settings: settings.success ? settings.data : shippingSettingsSchema.parse({}),
      zones: (zones ?? []).map((zone): ShippingZone => ({
        ...zone,
        base_rate: Number(zone.base_rate),
        per_500g_rate: Number(zone.per_500g_rate),
        free_above: zone.free_above === null ? null : Number(zone.free_above),
      })),
      state,
      weightGrams,
      orderValue,
      pincodeRule: rule ?? null,
    });
    return ok({ quote, state, stateGuessed: !chosen && state !== null, pincodeRule: rule ?? null });
  });
}
