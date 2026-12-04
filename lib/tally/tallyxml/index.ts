/**
 * Tally XML (Data Interchange) import / export.
 *
 *  · decodeTallyBytes(bytes)            → text + encoding (UTF-8, UTF-16 LE/BE, BOM sniffing)
 *  · parseTallyXml(text, ctx)           → records for a NEW company (ctx.books null) or
 *                                         new/changed records merged into ctx.books' company
 *  · buildTallyXml(books, opts)         → a file Tally can import, in the SAME format as the
 *                                         file the company came from (envelope, encoding, order;
 *                                         untouched elements byte-for-byte)
 *
 * Supports TallyPrime "Export → Masters / Transactions → XML (Data Interchange)",
 * Tally.ERP 9 exports and the XML of Tally's HTTP/ODBC integrations (ENVELOPE →
 * TALLYMESSAGE or COLLECTION). Tally's binary company data / backup files
 * (.900, .1800, .001, .tbk) are proprietary and NOT supported.
 */
import type { Books } from '../engine/books';
import type { TallyRecord } from '../types';
import { decodeTallyBytes as decode, type TallyEncoding } from './encoding';
import { importTallyXml } from './import';
import { exportTallyXml, type BuildOptions } from './export';

export type { TallyEncoding } from './encoding';
export type { BuildOptions } from './export';

/** Detect the encoding of a Tally XML file (BOM or byte sniffing) and decode it. */
export function decodeTallyBytes(bytes: Uint8Array): { text: string; encoding: TallyEncoding; bom: boolean } {
  return decode(bytes);
}

export interface TallyImportResult {
  /** Company name from SVCURRENTCOMPANY / REMOTECMPNAME / the file name. */
  companyName: string;
  /** Records to put into the store (new company: the company + all masters + vouchers). */
  records: TallyRecord[];
  /**
   * What the file held, by our record kind ('ledger', 'voucher' …), plus
   * 'created' / 'altered' / 'unchanged' / 'autoCreated' (missing masters made up)
   * and 'preserved' (Tally elements we keep verbatim but don't model).
   */
  counts: Record<string, number>;
  warnings: string[];
}

export interface ParseContext {
  /** null → create a new company; else merge into this company. */
  books: Books | null;
  fileName?: string;
  encoding?: TallyEncoding;
  /** The file started with a byte-order mark (default: true for UTF-16, false for UTF-8). */
  bom?: boolean;
  /** Financial year start for a new company (default: from the earliest voucher). */
  fyStart?: string;
}

/** Parse a Tally XML export into records. Never throws on malformed XML — problems become warnings. */
export function parseTallyXml(text: string, ctx: ParseContext): TallyImportResult {
  return importTallyXml(text, ctx);
}

/** Build a Tally XML file from the books (scope: masters, vouchers or both). */
export function buildTallyXml(
  books: Books,
  opts: BuildOptions,
): { text: string; bytes: Uint8Array; filename: string; mime: string } {
  return exportTallyXml(books, opts);
}

/** File extensions of Tally's own binary data / backup files (not importable). */
export const TALLY_BINARY_EXTENSIONS = ['.900', '.1800', '.001', '.tbk', '.tsf'];

/** True when a file name looks like a Tally binary data/backup file rather than XML. */
export function isTallyBinaryFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return TALLY_BINARY_EXTENSIONS.some((ext) => lower.endsWith(ext)) || /\.\d{3,4}$/.test(lower);
}

export const TALLY_BINARY_NOTICE =
  "Tally's company data and backup files (.900, .1800, .001, .tbk) use a proprietary binary format and cannot be opened here. In Tally, use Export → Masters / Transactions → Format: XML (Data Interchange), then open that .xml file.";
