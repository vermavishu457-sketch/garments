import { describe, expect, it } from 'vitest';
import { businessSchema, changePasswordSchema, profileSchema } from '@/lib/account/schemas';
import {
  authErrorKey,
  emailSchema,
  loginSchema,
  mobileSchema,
  newPasswordSchema,
  normalizeIndianMobile,
  optionalMobileSchema,
  passwordSchema,
  phoneOtpVerifySchema,
  safeNextPath,
  signupSchema,
  toE164,
} from '@/lib/auth/schemas';
import { gstinCheckDigit, validateGstin } from '@/lib/validation/india';

const firstIssue = (result: { success: boolean; error?: { issues: Array<{ message: string }> } }) =>
  result.success ? null : (result.error?.issues[0]?.message ?? null);

describe('phone normalisation', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['+91-98765-43210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    [' 98765 43210 ', '9876543210'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
    expect(mobileSchema.parse(input)).toBe(expected);
  });

  it.each([
    ['5876543210'], // Indian mobiles start with 6-9
    ['98765'],
    ['98765432101'],
    ['+1 415 555 2671'],
    ['abcdefghij'],
    [''],
  ])('rejects %s', (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
    expect(firstIssue(mobileSchema.safeParse(input))).toBe('errors.phoneInvalid');
  });

  it('handles null / undefined', () => {
    expect(normalizeIndianMobile(null)).toBeNull();
    expect(normalizeIndianMobile(undefined)).toBeNull();
  });

  it('builds the E.164 number Supabase expects', () => {
    expect(toE164('9876543210')).toBe('+919876543210');
  });

  it('optional phone: empty → undefined, value → validated', () => {
    expect(optionalMobileSchema.parse('')).toBeUndefined();
    expect(optionalMobileSchema.parse(undefined)).toBeUndefined();
    expect(optionalMobileSchema.parse('098765 43210')).toBe('9876543210');
    expect(optionalMobileSchema.safeParse('12345').success).toBe(false);
  });
});

describe('GSTIN validation (format + state code + checksum)', () => {
  const body = '27AAPFU0939F1Z'; // Maharashtra
  const valid = `${body}${gstinCheckDigit(body)}`;

  it('accepts a GSTIN with the right check digit and reports state + PAN', () => {
    expect(valid).toBe('27AAPFU0939F1ZV');
    const result = validateGstin(valid);
    expect(result).toEqual({ valid: true, stateCode: '27', stateName: 'Maharashtra', pan: 'AAPFU0939F' });
  });

  it('normalises case and whitespace', () => {
    expect(validateGstin(`  ${valid.toLowerCase()} `).valid).toBe(true);
  });

  it('rejects a wrong check digit', () => {
    expect(validateGstin(`${body}A`)).toEqual({ valid: false, reason: 'checksum' });
    // a single mistyped character inside the number also breaks the checksum
    expect(validateGstin('27AAPFU0938F1ZV')).toEqual({ valid: false, reason: 'checksum' });
  });

  it('rejects a bad format', () => {
    expect(validateGstin('27AAPFU0939F1Z')).toEqual({ valid: false, reason: 'format' });
    expect(validateGstin('27AAPFU0939F1YV')).toEqual({ valid: false, reason: 'format' }); // 14th char must be Z
    expect(validateGstin('AAAPFU0939F1ZV1')).toEqual({ valid: false, reason: 'format' });
  });

  it('rejects an unknown state code', () => {
    const unknown = '00AAPFU0939F1Z';
    expect(validateGstin(`${unknown}${gstinCheckDigit(unknown)}`)).toEqual({ valid: false, reason: 'state' });
  });

  const application = {
    business_name: 'Sharma Garments',
    gst_number: valid.toLowerCase(),
    pan: '',
    business_type: 'retailer',
    city: 'Pune',
    state: 'Maharashtra',
    expected_monthly_volume: '500 – 2,000 pcs',
  };

  it('business application: upper-cases the GSTIN, empty PAN → undefined', () => {
    const parsed = businessSchema.parse(application);
    expect(parsed.gst_number).toBe(valid);
    expect(parsed.pan).toBeUndefined();
  });

  it('business application: reports why a GSTIN is wrong', () => {
    const errors = (gst_number: string) =>
      businessSchema.safeParse({ ...application, gst_number }).error?.flatten().fieldErrors.gst_number;
    expect(errors(`${body}A`)).toEqual(['errors.gstinChecksum']);
    expect(errors('NOT-A-GSTIN')).toEqual(['errors.gstinFormat']);
  });

  it('business application: PAN must match the PAN inside the GSTIN', () => {
    expect(businessSchema.safeParse({ ...application, pan: 'aapfu0939f' }).success).toBe(true);
    const mismatch = businessSchema.safeParse({ ...application, pan: 'ABCDE1234F' });
    expect(mismatch.error?.flatten().fieldErrors.pan).toEqual(['errors.panMismatch']);
    const malformed = businessSchema.safeParse({ ...application, pan: '12345' });
    expect(malformed.error?.flatten().fieldErrors.pan).toEqual(['errors.pan']);
  });

  it('business application: rejects unknown state, type and volume', () => {
    const result = businessSchema.safeParse({
      ...application,
      state: 'Atlantis',
      business_type: 'admin',
      expected_monthly_volume: 'lots',
    });
    expect(result.error?.flatten().fieldErrors).toMatchObject({
      state: ['errors.state'],
      business_type: ['errors.businessType'],
      expected_monthly_volume: ['errors.volume'],
    });
  });

  it('business application: cannot smuggle role / status / credit fields', () => {
    const parsed = businessSchema.parse({
      ...application,
      role: 'admin',
      b2b_status: 'approved',
      credit_limit: 500000,
    });
    expect(parsed).not.toHaveProperty('role');
    expect(parsed).not.toHaveProperty('b2b_status');
    expect(parsed).not.toHaveProperty('credit_limit');
  });
});

describe('password rules', () => {
  it('accepts 8+ characters with a letter and a digit', () => {
    expect(passwordSchema.safeParse('tshirt2026').success).toBe(true);
    expect(passwordSchema.safeParse('कपड़ा12345').success).toBe(true); // any script counts as letters
  });

  it.each([
    ['short1', 'errors.passwordMin'],
    ['12345678', 'errors.passwordWeak'],
    ['onlyletters', 'errors.passwordWeak'],
    [`a1${'x'.repeat(71)}`, 'errors.passwordMax'],
  ])('rejects %s', (input, message) => {
    expect(firstIssue(passwordSchema.safeParse(input))).toBe(message);
  });

  it('new password must be confirmed', () => {
    const base = { password: 'tshirt2026', locale: 'en' };
    expect(newPasswordSchema.safeParse({ ...base, confirm_password: 'tshirt2026' }).success).toBe(true);
    const mismatch = newPasswordSchema.safeParse({ ...base, confirm_password: 'tshirt2027' });
    expect(mismatch.error?.flatten().fieldErrors.confirm_password).toEqual(['errors.passwordMismatch']);
    expect(changePasswordSchema.safeParse({ password: 'tshirt2026', confirm_password: 'x' }).success).toBe(
      false,
    );
  });

  it('sign-in does not apply strength rules to existing passwords', () => {
    expect(loginSchema.safeParse({ email: 'A@B.co ', password: 'old' }).success).toBe(true);
    expect(loginSchema.parse({ email: ' Buyer@Example.COM ', password: 'old' }).email).toBe(
      'buyer@example.com',
    );
    expect(firstIssue(loginSchema.safeParse({ email: 'a@b.co', password: '' }))).toBe(
      'errors.passwordRequired',
    );
  });
});

describe('sign-up / OTP / profile schemas', () => {
  it('e-mail is trimmed, lower-cased and validated', () => {
    expect(emailSchema.parse('  Buyer@Shop.IN ')).toBe('buyer@shop.in');
    expect(firstIssue(emailSchema.safeParse('not-an-email'))).toBe('errors.emailInvalid');
    expect(firstIssue(emailSchema.safeParse(''))).toBe('errors.emailRequired');
    expect(firstIssue(emailSchema.safeParse(undefined))).toBe('errors.emailRequired');
  });

  it('sign-up keeps the page language and ignores unknown fields such as role', () => {
    const parsed = signupSchema.parse({
      full_name: ' Asha Verma ',
      email: 'asha@example.com',
      password: 'tshirt2026',
      phone: '',
      locale: 'hi',
      role: 'admin',
    });
    expect(parsed).toMatchObject({ full_name: 'Asha Verma', locale: 'hi', phone: undefined });
    expect(parsed).not.toHaveProperty('role');
    expect(signupSchema.parse({ ...parsed, password: 'tshirt2026', locale: 'fr' }).locale).toBe('en');
  });

  it('OTP must be exactly 6 digits (spaces from SMS autofill are removed)', () => {
    const base = { phone: '9876543210', locale: 'en' };
    expect(phoneOtpVerifySchema.parse({ ...base, token: '123 456' }).token).toBe('123456');
    expect(phoneOtpVerifySchema.safeParse({ ...base, token: '12345' }).success).toBe(false);
    expect(phoneOtpVerifySchema.safeParse({ ...base, token: '12345a' }).success).toBe(false);
  });

  it('WhatsApp opt-in needs a mobile number', () => {
    const base = { full_name: 'Asha Verma', preferred_language: 'hi', whatsapp_opt_in: true };
    expect(profileSchema.safeParse({ ...base, phone: '' }).error?.flatten().fieldErrors.phone).toEqual([
      'errors.phoneForWhatsapp',
    ]);
    const parsed = profileSchema.parse({ ...base, phone: '+91 98765 43210' });
    expect(parsed).toMatchObject({ phone: '9876543210', whatsapp_opt_in: true, marketing_opt_in: false });
    expect(profileSchema.safeParse({ ...base, phone: '9876543210', preferred_language: 'ta' }).success).toBe(
      false,
    );
  });
});

describe('safeNextPath (?next= may only point back into this site)', () => {
  it.each([
    ['/account', '/account'],
    ['/account/orders?page=2', '/account/orders?page=2'],
    ['/hi/account/orders/abc#return', '/hi/account/orders/abc#return'],
    ['/checkout/pay/123', '/checkout/pay/123'],
    ['/admin', '/admin'],
    ['  /account  ', '/account'],
  ])('allows %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    ['https://evil.example/account'],
    ['//evil.example'],
    ['/\\evil.example'],
    ['\\\\evil.example'],
    ['javascript:alert(1)'],
    ['account'],
    [''],
    ['/account\n/x'],
    ['/\t/evil.example'],
    ['/auth/callback?next=/account'],
    ['/auth/signout'],
    ['/api/documents/invoice/1'],
    [`/${'a'.repeat(1001)}`],
  ])('rejects %s', (input) => {
    expect(safeNextPath(input)).toBeNull();
  });

  it('rejects non-strings', () => {
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(['/account'])).toBeNull();
    expect(safeNextPath(42)).toBeNull();
  });

  it('normalises dot segments so the result is what the browser will request', () => {
    expect(safeNextPath('/account/../admin')).toBe('/admin');
    expect(safeNextPath('/x/../auth/signout')).toBeNull();
  });
});

describe('authErrorKey (Supabase error → translated message key)', () => {
  it('maps known codes', () => {
    expect(authErrorKey({ code: 'invalid_credentials' })).toBe('errors.invalidCredentials');
    expect(authErrorKey({ code: 'email_not_confirmed' })).toBe('errors.emailNotConfirmed');
    expect(authErrorKey({ code: 'otp_expired' })).toBe('errors.otpExpired');
    expect(authErrorKey({ code: 'user_already_exists' })).toBe('errors.accountExists');
    expect(authErrorKey({ code: 'sms_send_failed' })).toBe('errors.smsUnavailable');
  });

  it('treats every rate limit the same way', () => {
    expect(authErrorKey({ status: 429 })).toBe('errors.rateLimited');
    expect(authErrorKey({ code: 'over_sms_send_rate_limit' })).toBe('errors.rateLimited');
    expect(authErrorKey({ message: 'Email rate limit exceeded' })).toBe('errors.rateLimited');
  });

  it('falls back to message text, then to a generic error (never the raw text)', () => {
    expect(authErrorKey({ message: 'Invalid login credentials' })).toBe('errors.invalidCredentials');
    expect(authErrorKey({ message: 'Token has expired or is invalid' })).toBe('errors.otpExpired');
    expect(authErrorKey({ message: 'relation "x" does not exist' })).toBe('errors.generic');
    expect(authErrorKey({})).toBe('errors.generic');
  });
});
