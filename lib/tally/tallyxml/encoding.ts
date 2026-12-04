/**
 * Byte ⇄ text for Tally XML files. Tally writes UTF-8 ("ASCII"/"UTF-8" export
 * option) or UTF-16 LE with a BOM ("Unicode"). Files without a BOM are sniffed
 * from their first bytes (`<\0` → UTF-16 LE, `\0<` → UTF-16 BE).
 */

export type TallyEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

export interface DecodedTally {
  /** Text without the byte-order mark. */
  text: string;
  encoding: TallyEncoding;
  /** The file started with a byte-order mark. */
  bom: boolean;
}

export function decodeTallyBytes(bytes: Uint8Array): DecodedTally {
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  if (b0 === 0xff && b1 === 0xfe) return { text: decode16(bytes, 2, true), encoding: 'utf-16le', bom: true };
  if (b0 === 0xfe && b1 === 0xff) return { text: decode16(bytes, 2, false), encoding: 'utf-16be', bom: true };
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf)
    return { text: decodeUtf8(bytes.subarray(3)), encoding: 'utf-8', bom: true };
  if (bytes.length >= 4) {
    // No BOM: look at the first few code units.
    if (b0 !== 0 && b1 === 0 && bytes[3] === 0)
      return { text: decode16(bytes, 0, true), encoding: 'utf-16le', bom: false };
    if (b0 === 0 && b1 !== 0 && bytes[2] === 0)
      return { text: decode16(bytes, 0, false), encoding: 'utf-16be', bom: false };
  }
  return { text: decodeUtf8(bytes), encoding: 'utf-8', bom: false };
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    // Old Tally.ERP 9 "ASCII" exports are really Windows-1252.
    try {
      return new TextDecoder('windows-1252').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function decode16(bytes: Uint8Array, offset: number, little: boolean): string {
  try {
    return new TextDecoder(little ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(
      bytes.subarray(offset),
    );
  } catch {
    // Runtimes without a utf-16be decoder.
    const n = (bytes.length - offset) >> 1;
    const chunks: string[] = [];
    const CHUNK = 8192;
    for (let i = 0; i < n; i += CHUNK) {
      const end = Math.min(n, i + CHUNK);
      const codes = new Array<number>(end - i);
      for (let j = i; j < end; j++) {
        const p = offset + j * 2;
        codes[j - i] = little ? bytes[p]! | (bytes[p + 1]! << 8) : (bytes[p]! << 8) | bytes[p + 1]!;
      }
      chunks.push(String.fromCharCode(...codes));
    }
    return chunks.join('');
  }
}

/** Encode text in a Tally encoding, optionally with a byte-order mark. */
export function encodeTallyText(text: string, encoding: TallyEncoding, bom: boolean): Uint8Array {
  if (encoding === 'utf-8') {
    const body = new TextEncoder().encode(text);
    if (!bom) return body;
    const out = new Uint8Array(body.length + 3);
    out.set([0xef, 0xbb, 0xbf], 0);
    out.set(body, 3);
    return out;
  }
  const little = encoding === 'utf-16le';
  const start = bom ? 2 : 0;
  const out = new Uint8Array(start + text.length * 2);
  if (bom) {
    out[0] = little ? 0xff : 0xfe;
    out[1] = little ? 0xfe : 0xff;
  }
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const p = start + i * 2;
    if (little) {
      out[p] = c & 0xff;
      out[p + 1] = c >> 8;
    } else {
      out[p] = c >> 8;
      out[p + 1] = c & 0xff;
    }
  }
  return out;
}
