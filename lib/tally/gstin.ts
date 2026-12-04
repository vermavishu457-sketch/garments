/**
 * Offline GSTIN / UIN validation (Alt+L "Validate GSTIN" in ledger and party masters).
 *
 * A GSTIN has 15 characters:
 *   1–2   State code (01–38, 97 Other Territory, 99 Centre Jurisdiction)
 *   3–12  PAN of the holder (or TAN for TDS deductors, a special id for UIN / OIDAR / NRTP)
 *   13    Entity number for the same PAN in the state (1–9, then A–Z)
 *   14    "Z" by default ("D" TDS deductor, "C" TCS collector; other letters for UIN/NRTP)
 *   15    Check character: the mod-36 checksum the GST Network publishes
 *
 * Checksum: map 0–9 → 0–9 and A–Z → 10–35; weight characters 1..14 alternately 1, 2, 1, 2 …;
 * add quotient + remainder of each product divided by 36; the check value is
 * (36 − sum mod 36) mod 36, written back as a character. No network calls.
 */
import { GST_STATE_CODES } from './defaults';

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Expected 15th character of a GSTIN whose first 14 characters are given (null if not alphanumeric). */
export function gstinCheckChar(first14: string): string | null {
  const s = first14.toUpperCase();
  if (s.length !== 14) return null;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(s[i]!);
    if (v < 0) return null;
    const product = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

export type GstinKind = 'Regular' | 'TDS Deductor' | 'TCS Collector' | 'UIN / Other';

export interface GstinInfo {
  gstin: string;
  valid: boolean;
  /** Problems found, in the order they were checked (empty when valid). */
  errors: string[];
  stateCode?: string;
  state?: string;
  /** PAN embedded in a regular GSTIN (characters 3–12). */
  pan?: string;
  /** Holder type from the 4th PAN character (Company, Individual, Firm …). */
  panHolder?: string;
  entityNumber?: string;
  kind?: GstinKind;
  checkChar?: string;
  expectedCheckChar?: string;
}

/** 4th character of a PAN → holder type (Income Tax Department rules). */
export const PAN_HOLDER: Record<string, string> = {
  P: 'Individual',
  C: 'Company',
  H: 'Hindu Undivided Family',
  F: 'Firm / LLP',
  A: 'Association of Persons',
  T: 'Trust',
  B: 'Body of Individuals',
  L: 'Local Authority',
  J: 'Artificial Juridical Person',
  G: 'Government',
};

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Validate a GSTIN/UIN offline: structure, state code, checksum; extracts state and PAN. */
export function validateGstin(input: string): GstinInfo {
  const gstin = input.replace(/\s+/g, '').toUpperCase();
  const info: GstinInfo = { gstin, valid: false, errors: [] };
  if (!gstin) {
    info.errors.push('Enter a GSTIN/UIN');
    return info;
  }
  if (gstin.length !== 15) {
    info.errors.push(`A GSTIN/UIN has 15 characters (this one has ${gstin.length})`);
    return info;
  }
  if (!/^[0-9A-Z]{15}$/.test(gstin)) {
    info.errors.push('A GSTIN/UIN has only letters and digits');
    return info;
  }
  const code = gstin.slice(0, 2);
  info.stateCode = code;
  const state = GST_STATE_CODES[code];
  if (!/^\d{2}$/.test(code) || !state) info.errors.push(`State code ${code} is not a valid GST state code`);
  else info.state = state;

  const middle = gstin.slice(2, 12);
  info.entityNumber = gstin[12];
  const marker = gstin[13]!;
  info.kind =
    marker === 'Z'
      ? 'Regular'
      : marker === 'D'
        ? 'TDS Deductor'
        : marker === 'C'
          ? 'TCS Collector'
          : 'UIN / Other';
  if (PAN_RE.test(middle)) {
    info.pan = middle;
    info.panHolder = PAN_HOLDER[middle[3]!];
    if (!info.panHolder && info.kind === 'Regular')
      info.errors.push(`The 4th character of the PAN (${middle[3]}) is not a valid holder type`);
  } else if (info.kind === 'Regular') {
    info.errors.push('Characters 3–12 must be a PAN (5 letters, 4 digits, 1 letter)');
  }
  if (info.kind === 'Regular' && !/[1-9A-Z]/.test(info.entityNumber ?? ''))
    info.errors.push('The 13th character (entity number) cannot be 0');

  info.checkChar = gstin[14];
  info.expectedCheckChar = gstinCheckChar(gstin.slice(0, 14)) ?? undefined;
  if (info.expectedCheckChar && info.checkChar !== info.expectedCheckChar)
    info.errors.push(
      `Check character is ${info.checkChar}; a valid GSTIN with these 14 characters ends in ${info.expectedCheckChar}`,
    );
  info.valid = info.errors.length === 0;
  return info;
}
