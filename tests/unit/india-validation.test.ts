import { describe, expect, it } from 'vitest';
import {
  guessStateFromPincode,
  INDIAN_STATES,
  isIndianState,
  sameState,
  STATE_NAMES,
  stateCodeOf,
  stateNameOfCode,
} from '@/lib/india/states';
import { normalizePhone, telLink, toE164India, whatsappLink } from '@/lib/utils';
import {
  addressSchema,
  formatAddress,
  GSTIN_REGEX,
  gstinCheckDigit,
  gstinSchema,
  MOBILE_REGEX,
  optionalGstinSchema,
  PAN_REGEX,
  phoneSchema,
  PINCODE_REGEX,
  pincodeSchema,
  stateSchema,
  validateGstin,
} from '@/lib/validation/india';

/** Publicly listed GSTINs of large companies – used only to prove the checksum algorithm. */
const KNOWN_VALID: Array<[gstin: string, state: string, pan: string]> = [
  ['27AAPFU0939F1ZV', 'Maharashtra', 'AAPFU0939F'],
  ['24AAACC1206D1ZM', 'Gujarat', 'AAACC1206D'],
  ['33AAACH7409R1Z8', 'Tamil Nadu', 'AAACH7409R'],
  ['27AAACR5055K1Z7', 'Maharashtra', 'AAACR5055K'],
];

describe('validateGstin', () => {
  it.each(KNOWN_VALID)('%s is valid (%s)', (gstin, stateName, pan) => {
    expect(validateGstin(gstin)).toEqual({ valid: true, stateCode: gstin.slice(0, 2), stateName, pan });
  });

  it('accepts lower case and surrounding spaces (people paste from WhatsApp)', () => {
    expect(validateGstin('  27aapfu0939f1zv ')).toMatchObject({ valid: true, stateCode: '27' });
  });

  it('detects every single-character substitution in a valid number', () => {
    const original = '27AAPFU0939F1ZV';
    const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let checked = 0;
    for (let i = 0; i < original.length; i++) {
      for (const ch of alphabet) {
        if (ch === original[i]) continue;
        const tampered = original.slice(0, i) + ch + original.slice(i + 1);
        expect(validateGstin(tampered).valid, tampered).toBe(false);
        checked++;
      }
    }
    expect(checked).toBe(15 * 35);
  });

  it.each([
    ['27AAPFU0939F1ZW', 'checksum'], // wrong check digit
    ['27AAPFU0939F2ZV', 'checksum'], // entity number changed
    ['27AAPFU0993F1ZV', 'checksum'], // two digits transposed
    ['29AAPFU0939F1ZV', 'checksum'], // another state, same PAN → different check digit
    ['00AAPFU0939F1ZV', 'state'], // no such state code
    ['39AAPFU0939F1ZV', 'state'],
    ['27AAPFU0939F1Z', 'format'], // 14 characters
    ['27AAPFU0939F1ZVX', 'format'], // 16 characters
    ['27AAPFU0939F1AV', 'format'], // 14th character must be Z
    ['27AAPFU0939F0ZV', 'format'], // entity number cannot be 0
    ['2AAAPFU0939F1ZV', 'format'],
    ['27AAPF10939F1ZV', 'format'],
    ['', 'format'],
    ['not a gstin', 'format'],
  ] as const)('%s → invalid (%s)', (gstin, reason) => {
    expect(validateGstin(gstin)).toEqual({ valid: false, reason });
  });

  it('accepts the special "other territory" codes when the checksum matches', () => {
    for (const code of ['97', '99']) {
      const first14 = `${code}AAPFU0939F1Z`;
      const gstin = first14 + gstinCheckDigit(first14);
      expect(validateGstin(gstin)).toMatchObject({ valid: true, stateCode: code, stateName: null });
    }
  });

  it('gstinCheckDigit is deterministic and one of 36 characters', () => {
    for (const [gstin] of KNOWN_VALID) {
      expect(gstinCheckDigit(gstin.slice(0, 14))).toBe(gstin[14]);
    }
    for (const state of INDIAN_STATES) {
      const digit = gstinCheckDigit(`${state.code}ABCDE1234F1Z`);
      expect(digit).toMatch(/^[0-9A-Z]$/);
      expect(validateGstin(`${state.code}ABCDE1234F1Z${digit}`)).toMatchObject({
        valid: true,
        stateName: state.name,
        pan: 'ABCDE1234F',
      });
    }
  });

  it('the format regex matches the database CHECK constraint on profiles.gst_number', () => {
    expect(GSTIN_REGEX.source).toBe('^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
    expect(PAN_REGEX.source).toBe('^[A-Z]{5}[0-9]{4}[A-Z]$');
  });
});

describe('gstinSchema / optionalGstinSchema', () => {
  it('normalises to upper case', () => {
    expect(gstinSchema.parse(' 27aapfu0939f1zv ')).toBe('27AAPFU0939F1ZV');
  });

  it('rejects a bad checksum with a readable message', () => {
    const result = gstinSchema.safeParse('27AAPFU0939F1ZX');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]!.message).toBe('Enter a valid 15-character GSTIN');
  });

  it('optional: empty / missing → undefined, present → validated', () => {
    expect(optionalGstinSchema.parse(undefined)).toBeUndefined();
    expect(optionalGstinSchema.parse('')).toBeUndefined();
    expect(optionalGstinSchema.parse('   ')).toBeUndefined();
    expect(optionalGstinSchema.parse('27aapfu0939f1zv')).toBe('27AAPFU0939F1ZV');
    expect(optionalGstinSchema.safeParse('27AAPFU0939F1ZX').success).toBe(false);
  });
});

describe('PAN', () => {
  it.each([
    ['AAPFU0939F', true],
    ['ABCDE1234F', true],
    ['abcde1234f', false],
    ['ABCD1234F', false],
    ['ABCDE12345', false],
    ['ABCDE1234FF', false],
  ])('%s → %s', (pan, valid) => {
    expect(PAN_REGEX.test(pan)).toBe(valid);
  });
});

describe('phone numbers', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['+91-98765-43210', '9876543210'],
    ['0091 9876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['(98765) 43210', '9876543210'],
    ['  6000000000  ', '6000000000'],
  ])('phoneSchema normalises %s → %s', (input, expected) => {
    expect(phoneSchema.parse(input)).toBe(expected);
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    ['5876543210'], // Indian mobiles start with 6–9
    ['1234567890'],
    ['98765'],
    ['987654321'],
    [''],
    ['abcdefghij'],
    ['+91'],
  ])('phoneSchema rejects %s', (input) => {
    const result = phoneSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]!.message).toBe('Enter a valid 10-digit Indian mobile number');
    }
  });

  it('MOBILE_REGEX matches the database CHECK constraint on addresses.phone', () => {
    expect(MOBILE_REGEX.source).toBe('^[6-9][0-9]{9}$');
  });

  it('formats links for WhatsApp, tel: and OTP (E.164)', () => {
    expect(normalizePhone(null)).toBe('');
    expect(toE164India('098765 43210')).toBe('+919876543210');
    expect(whatsappLink('98765 43210')).toBe('https://wa.me/919876543210');
    expect(whatsappLink('+91 98765 43210', 'Hi, I need 200 pcs')).toBe(
      'https://wa.me/919876543210?text=Hi%2C%20I%20need%20200%20pcs',
    );
    expect(telLink('98765 43210')).toBe('tel:+919876543210');
    expect(telLink('+91 98765 43210')).toBe('tel:+919876543210');
  });
});

describe('PIN codes', () => {
  it.each([
    ['110001', true],
    ['400001', true],
    ['999999', true],
    [' 560001 ', true],
    ['010001', false], // never starts with 0
    ['11000', false],
    ['1100011', false],
    ['11000A', false],
    ['', false],
  ])('pincodeSchema %s → %s', (pin, valid) => {
    expect(pincodeSchema.safeParse(pin).success).toBe(valid);
  });

  it('PINCODE_REGEX matches the database CHECK constraint', () => {
    expect(PINCODE_REGEX.source).toBe('^[1-9][0-9]{5}$');
  });

  it.each([
    ['110001', 'Delhi'],
    ['122001', 'Haryana'],
    ['141001', 'Punjab'],
    ['160017', 'Chandigarh'], // 3-digit prefix wins over Punjab's "16"
    ['171001', 'Himachal Pradesh'],
    ['190001', 'Jammu and Kashmir'],
    ['194101', 'Ladakh'],
    ['201301', 'Uttar Pradesh'],
    ['248001', 'Uttarakhand'],
    ['302001', 'Rajasthan'],
    ['380001', 'Gujarat'],
    ['400001', 'Maharashtra'],
    ['403001', 'Goa'],
    ['462001', 'Madhya Pradesh'],
    ['492001', 'Chhattisgarh'],
    ['500001', 'Telangana'],
    ['520001', 'Andhra Pradesh'],
    ['560001', 'Karnataka'],
    ['600001', 'Tamil Nadu'],
    ['605001', 'Puducherry'],
    ['641001', 'Tamil Nadu'], // Tiruppur / Coimbatore knitwear belt
    ['682001', 'Kerala'],
    ['700001', 'West Bengal'],
    ['737101', 'Sikkim'],
    ['751001', 'Odisha'],
    ['781001', 'Assam'],
    ['793001', 'Meghalaya'],
    ['800001', 'Bihar'],
    ['834001', 'Jharkhand'],
  ])('guessStateFromPincode(%s) → %s', (pin, state) => {
    expect(guessStateFromPincode(pin)).toBe(state);
  });

  it.each([['999999'], ['900001'], ['12345'], ['abcdef'], [''], ['011000']])(
    'guessStateFromPincode(%s) → null (unknown prefix or invalid)',
    (pin) => {
      expect(guessStateFromPincode(pin)).toBeNull();
    },
  );

  it('only ever guesses a real state name', () => {
    for (let prefix = 100; prefix <= 999; prefix++) {
      const guess = guessStateFromPincode(`${prefix}001`);
      if (guess !== null) expect(isIndianState(guess), `${prefix} → ${guess}`).toBe(true);
    }
  });
});

describe('states', () => {
  it('lists 28 states + 8 union territories with unique names and GST codes', () => {
    expect(INDIAN_STATES).toHaveLength(36);
    expect(new Set(INDIAN_STATES.map((s) => s.code)).size).toBe(36);
    expect(new Set(STATE_NAMES).size).toBe(36);
    for (const s of INDIAN_STATES) expect(s.code).toMatch(/^[0-3][0-9]$/);
  });

  it('maps names ↔ GST state codes', () => {
    expect(stateCodeOf('Maharashtra')).toBe('27');
    expect(stateCodeOf(' delhi ')).toBe('07');
    expect(stateCodeOf('Atlantis')).toBeNull();
    expect(stateCodeOf(null)).toBeNull();
    expect(stateNameOfCode('33')).toBe('Tamil Nadu');
    expect(stateNameOfCode('00')).toBeNull();
    expect(stateNameOfCode(undefined)).toBeNull();
    for (const s of INDIAN_STATES) expect(stateNameOfCode(stateCodeOf(s.name))).toBe(s.name);
  });

  it('sameState ignores case and spaces; missing values are never "same"', () => {
    expect(sameState('Uttar Pradesh', ' uttar pradesh')).toBe(true);
    expect(sameState('Uttar Pradesh', 'Uttarakhand')).toBe(false);
    expect(sameState(null, null)).toBe(false);
    expect(sameState('', '')).toBe(false);
  });

  it('stateSchema only accepts exact names from the list', () => {
    expect(stateSchema.parse(' Karnataka ')).toBe('Karnataka');
    expect(stateSchema.safeParse('karnataka').success).toBe(false);
    expect(stateSchema.safeParse('Bombay').success).toBe(false);
    expect(stateSchema.safeParse('').success).toBe(false);
  });
});

describe('addressSchema / formatAddress', () => {
  const valid = {
    name: 'Asha Verma',
    phone: '+91 98765 43210',
    line1: '14, Industrial Area Phase 2',
    line2: '',
    city: 'Ludhiana',
    state: 'Punjab',
    pincode: '141003',
  };

  it('parses, normalises the phone and applies defaults', () => {
    expect(addressSchema.parse(valid)).toEqual({
      ...valid,
      phone: '9876543210',
      label: 'Home',
      is_billing: false,
      is_default: false,
    });
  });

  it.each([
    ['name', { name: 'A' }],
    ['phone', { phone: '12345' }],
    ['line1', { line1: 'x' }],
    ['city', { city: '' }],
    ['state', { state: 'Punjab State' }],
    ['pincode', { pincode: '14100' }],
  ])('reports an error on %s', (field, overrides) => {
    const result = addressSchema.safeParse({ ...valid, ...overrides });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((i) => i.path[0])).toContain(field);
  });

  it('formats a snapshot on one line, skipping empty parts', () => {
    expect(formatAddress({ ...valid, line2: 'Near Focal Point' })).toBe(
      '14, Industrial Area Phase 2, Near Focal Point, Ludhiana, Punjab 141003',
    );
    expect(formatAddress({ line1: 'Shop 4', city: 'Surat' })).toBe('Shop 4, Surat');
    expect(formatAddress(null)).toBe('');
  });
});
