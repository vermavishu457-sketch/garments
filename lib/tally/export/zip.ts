/**
 * Minimal ZIP writer / reader (no dependency) for the .xlsx writer, the
 * compressed backup and the multi-report ".zip of separate files".
 *
 *  · CRC-32 (IEEE 802.3, the zip / PNG polynomial 0xEDB88320).
 *  · Entries are DEFLATEd through the browser's CompressionStream('deflate-raw')
 *    when it exists (Chromium, Firefox, Safari 16.4+, Node 21+), else STOREd.
 *  · File names are UTF-8 (general purpose flag bit 11). No zip64: entries and
 *    archives stay under 4 GB, far above anything the app writes.
 *  · unzip() reads what zip() writes and ordinary archives from other tools
 *    (STORE and DEFLATE entries; data descriptors are read from the central directory).
 *
 * Pure module (no DOM) so it is unit-tested in Node.
 */

export interface ZipEntry {
  /** Path inside the archive ("xl/workbook.xml"). Forward slashes. */
  name: string;
  data: Uint8Array | string;
  /** Modification time (default: now). */
  date?: Date;
}

export interface UnzippedEntry {
  name: string;
  data: Uint8Array;
}

/* ---------------------------------------------------------------- CRC-32 */

let CRC_TABLE: Uint32Array | null = null;

function crcTable(): Uint32Array {
  if (CRC_TABLE) return CRC_TABLE;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  CRC_TABLE = t;
  return t;
}

/** CRC-32 of `data` (pass a previous result as `crc` to continue a running checksum). */
export function crc32(data: Uint8Array | string, crc = 0): number {
  const bytes = typeof data === 'string' ? utf8(data) : data;
  const t = crcTable();
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
export function utf8(s: string): Uint8Array {
  return encoder.encode(s);
}

/* ------------------------------------------------------------- deflate */

/** Whether this runtime can DEFLATE (CompressionStream 'deflate-raw'). */
export function canDeflate(): boolean {
  try {
    if (typeof CompressionStream === 'undefined') return false;
    new CompressionStream('deflate-raw' as CompressionFormat);
    return true;
  } catch {
    return false;
  }
}

async function pipe(data: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const source = new Blob([data as BlobPart]).stream();
  const out = source.pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return pipe(data, new CompressionStream('deflate-raw' as CompressionFormat));
}

export function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return pipe(data, new DecompressionStream('deflate-raw' as CompressionFormat));
}

/* ----------------------------------------------------------------- write */

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31),
    date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

interface Prepared {
  name: Uint8Array;
  crc: number;
  size: number;
  method: 0 | 8;
  body: Uint8Array;
  time: number;
  date: number;
}

function assemble(items: Prepared[]): Uint8Array {
  let total = 22;
  for (const it of items) total += 30 + it.name.length + it.body.length + 46 + it.name.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let p = 0;
  const offsets: number[] = [];
  for (const it of items) {
    offsets.push(p);
    view.setUint32(p, 0x04034b50, true);
    view.setUint16(p + 4, 20, true); // version needed: 2.0
    view.setUint16(p + 6, 0x0800, true); // UTF-8 names
    view.setUint16(p + 8, it.method, true);
    view.setUint16(p + 10, it.time, true);
    view.setUint16(p + 12, it.date, true);
    view.setUint32(p + 14, it.crc, true);
    view.setUint32(p + 18, it.body.length, true);
    view.setUint32(p + 22, it.size, true);
    view.setUint16(p + 26, it.name.length, true);
    view.setUint16(p + 28, 0, true);
    out.set(it.name, p + 30);
    p += 30 + it.name.length;
    out.set(it.body, p);
    p += it.body.length;
  }
  const cdStart = p;
  items.forEach((it, i) => {
    view.setUint32(p, 0x02014b50, true);
    view.setUint16(p + 4, 20, true); // made by: MS-DOS, 2.0
    view.setUint16(p + 6, 20, true);
    view.setUint16(p + 8, 0x0800, true);
    view.setUint16(p + 10, it.method, true);
    view.setUint16(p + 12, it.time, true);
    view.setUint16(p + 14, it.date, true);
    view.setUint32(p + 16, it.crc, true);
    view.setUint32(p + 20, it.body.length, true);
    view.setUint32(p + 24, it.size, true);
    view.setUint16(p + 28, it.name.length, true);
    view.setUint16(p + 30, 0, true); // extra
    view.setUint16(p + 32, 0, true); // comment
    view.setUint16(p + 34, 0, true); // disk
    view.setUint16(p + 36, 0, true); // internal attributes
    view.setUint32(p + 38, 0, true); // external attributes
    view.setUint32(p + 42, offsets[i]!, true);
    out.set(it.name, p + 46);
    p += 46 + it.name.length;
  });
  const cdSize = p - cdStart;
  view.setUint32(p, 0x06054b50, true);
  view.setUint16(p + 4, 0, true);
  view.setUint16(p + 6, 0, true);
  view.setUint16(p + 8, items.length, true);
  view.setUint16(p + 10, items.length, true);
  view.setUint32(p + 12, cdSize, true);
  view.setUint32(p + 16, cdStart, true);
  view.setUint16(p + 20, 0, true);
  return out;
}

function prepare(e: ZipEntry, body: Uint8Array | null, raw: Uint8Array): Prepared {
  const { time, date } = dosDateTime(e.date ?? new Date());
  const name = utf8(e.name.replace(/\\/g, '/').replace(/^\/+/, ''));
  // Keep the deflated body only when it is actually smaller.
  const deflated = body && body.length < raw.length ? body : null;
  return {
    name,
    crc: crc32(raw),
    size: raw.length,
    method: deflated ? 8 : 0,
    body: deflated ?? raw,
    time,
    date,
  };
}

/** Build a zip with every entry STOREd (synchronous; no compression). */
export function zipStore(entries: ZipEntry[]): Uint8Array {
  return assemble(
    entries.map((e) => {
      const raw = typeof e.data === 'string' ? utf8(e.data) : e.data;
      return prepare(e, null, raw);
    }),
  );
}

/** Build a zip; entries are DEFLATEd when the runtime can (else STOREd). */
export async function zip(entries: ZipEntry[], opts: { compress?: boolean } = {}): Promise<Uint8Array> {
  const compress = opts.compress !== false && canDeflate();
  const items: Prepared[] = [];
  for (const e of entries) {
    const raw = typeof e.data === 'string' ? utf8(e.data) : e.data;
    let body: Uint8Array | null = null;
    if (compress && raw.length > 64) {
      try {
        body = await deflateRaw(raw);
      } catch {
        body = null;
      }
    }
    items.push(prepare(e, body, raw));
  }
  return assemble(items);
}

/* ------------------------------------------------------------------ read */

/** "PK\x03\x04" (or an empty archive "PK\x05\x06"). */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6))
  );
}

export class ZipError extends Error {}

/** Read every file of a zip (STORE / DEFLATE). Checks each entry's CRC-32. */
export async function unzip(bytes: Uint8Array): Promise<UnzippedEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('Not a zip file (no end of central directory).');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const out: UnzippedEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50)
      throw new ZipError('Damaged zip file (central directory).');
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const csize = view.getUint32(p + 20, true);
    const usize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // folder
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50)
      throw new ZipError(`Damaged zip file (${name}).`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = bytes.subarray(start, start + csize);
    let data: Uint8Array;
    if (method === 0) data = body.slice();
    else if (method === 8) data = await inflateRaw(body);
    else throw new ZipError(`"${name}" uses an unsupported compression method (${method}).`);
    if (data.length !== usize || crc32(data) !== crc)
      throw new ZipError(`"${name}" is damaged (CRC check failed).`);
    out.push({ name, data });
  }
  return out;
}
