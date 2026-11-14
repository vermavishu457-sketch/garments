import { describe, expect, it } from 'vitest';
import { isIndianState } from '@/lib/india/states';
import {
  brandSchema,
  commerceSchema,
  customizationSchema,
  notificationSettingsSchema,
  parseSettings,
  PRIVATE_SETTINGS_SCHEMAS,
  SETTINGS_SCHEMAS,
  shippingSettingsSchema,
  type SettingsKey,
} from '@/lib/data/settings-schema';

const KEYS = Object.keys(SETTINGS_SCHEMAS) as SettingsKey[];

describe('parseSettings – nothing configured yet', () => {
  const settings = parseSettings([]);

  it('returns every section with defaults so the site renders before setup', () => {
    for (const key of KEYS) expect(settings[key], key).toBeDefined();
    expect(Object.keys(settings).sort()).toEqual([...KEYS, 'isPlaceholder'].sort());
  });

  it('flags the site as placeholder until the brand section is saved', () => {
    expect(settings.isPlaceholder).toBe(true);
  });

  it('brand defaults are obvious placeholders, not an invented company', () => {
    expect(settings.brand.name).toBe('Your Brand');
    expect(settings.brand.city).toBe('Your City');
    expect(settings.brand.state).toBe('');
    expect(settings.brand.founded_year).toBeNull();
    expect(settings.brand.logo_url).toBeNull();
    expect(settings.brand.tagline_hi).toMatch(/[ऀ-ॿ]/);
  });

  it('contact defaults are unmistakably fake (zeros / example.com)', () => {
    expect(settings.contact.phone).toBe('+91 00000 00000');
    expect(settings.contact.email).toMatch(/@example\.com$/);
    expect(settings.contact.pincode).toBe('000000');
    expect(settings.contact.map_embed_url).toBeNull();
  });

  it('never invents statistics: every default stat has no value', () => {
    expect(settings.stats.length).toBeGreaterThan(0);
    for (const stat of settings.stats) {
      expect(stat.value, stat.key).toBeNull();
      expect(stat.label_en.trim()).not.toBe('');
      expect(stat.label_hi).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('never invents legal identifiers or certifications', () => {
    expect(settings.legal).toEqual({ gstin: '', pan: '', cin: '', udyam: '', certifications: [] });
    expect(settings.bank).toEqual({
      account_name: '',
      account_number: '',
      ifsc: '',
      bank_name: '',
      branch: '',
      upi_id: '',
    });
    for (const value of Object.values(settings.social)) expect(value).toBeNull();
  });

  it('business decisions the client must CONFIRM default to the safe side', () => {
    // COD off, no free-shipping promise, no invented charges or prices
    expect(settings.shipping).toMatchObject({
      mode: 'flat',
      flat_rate: 0,
      free_above: null,
      cod_enabled: false,
      cod_fee: 0,
      cod_max_order: 0,
      regions: [],
    });
    expect(settings.commerce).toMatchObject({
      advance_percent: 50,
      quote_validity_days: 7,
      sample_charge: 0,
      sample_refundable_against_order: false,
      first_order_coupon: '',
    });
    for (const key of [
      'logo_print',
      'logo_embroidery',
      'woven_label',
      'hang_tag',
      'custom_packaging',
    ] as const) {
      expect(settings.customization[key]).toEqual({ per_piece: 0, setup: 0 });
    }
    expect(settings.catalog.b2b_price_visibility).toBe('login');
    expect(settings.announcement.enabled).toBe(false);
    expect(settings.seo.public_price_note).toBe('');
  });

  it('private settings are not part of the public settings object', () => {
    expect('notifications' in settings).toBe(false);
    expect(Object.keys(PRIVATE_SETTINGS_SCHEMAS)).toEqual(['notifications']);
    expect(notificationSettingsSchema.parse({})).toEqual({
      staff_emails: [],
      daily_summary: true,
      whatsapp_api_enabled: false,
    });
  });
});

describe('parseSettings – saved rows', () => {
  it('a saved brand row clears the placeholder flag and overrides defaults', () => {
    const settings = parseSettings([
      {
        key: 'brand',
        value: { name: 'Shree Knitwears', city: 'Ludhiana', state: 'Punjab', founded_year: '1998' },
      },
    ]);
    expect(settings.isPlaceholder).toBe(false);
    expect(settings.brand).toMatchObject({
      name: 'Shree Knitwears',
      city: 'Ludhiana',
      state: 'Punjab',
      founded_year: 1998,
    });
    expect(isIndianState(settings.brand.state)).toBe(true);
    // untouched fields keep their defaults
    expect(settings.brand.tagline_en).toBe(brandSchema.parse({}).tagline_en);
  });

  it('other rows do not clear the placeholder flag', () => {
    expect(parseSettings([{ key: 'contact', value: { phone: '+91 98765 43210' } }]).isPlaceholder).toBe(true);
  });

  it('coerces numbers typed into admin forms', () => {
    const settings = parseSettings([
      {
        key: 'shipping',
        value: { mode: 'weight', flat_rate: '79', free_above: '999', cod_enabled: true, cod_fee: '40' },
      },
      { key: 'commerce', value: { advance_percent: '30', return_window_days: '10' } },
      { key: 'customization', value: { logo_print: { per_piece: '12.5', setup: '1500' }, min_qty: '100' } },
    ]);
    expect(settings.shipping).toMatchObject({
      mode: 'weight',
      flat_rate: 79,
      free_above: 999,
      cod_enabled: true,
      cod_fee: 40,
    });
    expect(settings.commerce.advance_percent).toBe(30);
    expect(settings.commerce.return_window_days).toBe(10);
    expect(settings.customization.logo_print).toEqual({ per_piece: 12.5, setup: 1500 });
    expect(settings.customization.woven_label).toEqual({ per_piece: 0, setup: 0 });
    expect(settings.customization.min_qty).toBe(100);
  });

  it('trims strings and turns blank optional links into null', () => {
    const settings = parseSettings([
      { key: 'social', value: { instagram: '  https://instagram.com/x  ', facebook: '', youtube: null } },
      { key: 'contact', value: { phone: '  +91 98765 43210 ' } },
    ]);
    expect(settings.social.instagram).toBe('https://instagram.com/x');
    expect(settings.social.facebook).toBeNull();
    expect(settings.social.youtube).toBeNull();
    expect(settings.contact.phone).toBe('+91 98765 43210');
  });

  it('keeps real stats and certifications once the admin enters them', () => {
    const settings = parseSettings([
      { key: 'stats', value: [{ key: 'years', label_en: 'Years in business', value: '27', suffix: '+' }] },
      { key: 'legal', value: { gstin: '27AAPFU0939F1ZV', certifications: [{ name: 'ISO 9001:2015' }] } },
    ]);
    expect(settings.stats).toEqual([
      { key: 'years', label_en: 'Years in business', label_hi: '', value: 27, suffix: '+' },
    ]);
    expect(settings.legal.certifications).toEqual([{ name: 'ISO 9001:2015', number: '', image: null }]);
  });

  it('ignores unknown keys and unknown fields', () => {
    const settings = parseSettings([
      { key: 'made_up', value: { a: 1 } },
      { key: 'brand', value: { name: 'X', is_admin: true } },
    ]);
    expect('made_up' in settings).toBe(false);
    expect('is_admin' in settings.brand).toBe(false);
  });
});

describe('parseSettings – a corrupt row must never take the site down', () => {
  it.each([
    ['a string', 'oops'],
    ['a number', 42],
    ['an array', [1, 2, 3]],
    ['wrong field types', { advance_percent: 'half', quote_validity_days: {} }],
    ['out-of-range values', { advance_percent: 250 }],
  ])('commerce row is %s → defaults', (_label, value) => {
    const settings = parseSettings([{ key: 'commerce', value }]);
    expect(settings.commerce).toEqual(commerceSchema.parse({}));
  });

  it('a null value behaves like a missing row', () => {
    const settings = parseSettings([{ key: 'shipping', value: null }]);
    expect(settings.shipping).toEqual(shippingSettingsSchema.parse({}));
  });

  it('corrupt stats fall back to the default (value-less) list', () => {
    for (const value of ['oops', { years: 10 }, [{ label_en: 'no key' }]]) {
      const settings = parseSettings([{ key: 'stats', value }]);
      expect(settings.stats.map((s) => s.key)).toEqual([
        'years',
        'capacity',
        'machines',
        'team',
        'states',
        'delivered',
      ]);
      for (const stat of settings.stats) expect(stat.value).toBeNull();
    }
  });

  it('one corrupt section does not affect the others', () => {
    const settings = parseSettings([
      { key: 'brand', value: { name: 'Real Name' } },
      { key: 'shipping', value: { mode: 'teleport' } },
      { key: 'customization', value: { logo_print: 'free' } },
    ]);
    expect(settings.brand.name).toBe('Real Name');
    expect(settings.isPlaceholder).toBe(false);
    expect(settings.shipping).toEqual(shippingSettingsSchema.parse({}));
    expect(settings.customization).toEqual(customizationSchema.parse({}));
  });

  it('every schema accepts an empty object (or nothing, for stats)', () => {
    for (const key of KEYS) {
      const parsed = SETTINGS_SCHEMAS[key].safeParse(key === 'stats' ? undefined : {});
      expect(parsed.success, key).toBe(true);
    }
  });

  it('rejects impossible business values instead of silently using them', () => {
    expect(commerceSchema.safeParse({ advance_percent: -5 }).success).toBe(false);
    expect(commerceSchema.safeParse({ advance_percent: 101 }).success).toBe(false);
    expect(shippingSettingsSchema.safeParse({ flat_rate: -1 }).success).toBe(false);
    expect(notificationSettingsSchema.safeParse({ staff_emails: ['not-an-email'] }).success).toBe(false);
  });
});
