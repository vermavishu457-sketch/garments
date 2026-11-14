/**
 * The phone number travels from the login form to /otp in sessionStorage,
 * not in the URL (keeps it out of browser history, referrers and server logs).
 */
export const OTP_PHONE_KEY = 'auth:otp-phone';

export function rememberOtpPhone(phone: string | null): void {
  try {
    if (phone) window.sessionStorage.setItem(OTP_PHONE_KEY, phone);
    else window.sessionStorage.removeItem(OTP_PHONE_KEY);
  } catch {
    // storage blocked (private mode): /otp simply asks for the number again
  }
}

export function readOtpPhone(): string | null {
  try {
    return window.sessionStorage.getItem(OTP_PHONE_KEY);
  } catch {
    return null;
  }
}
