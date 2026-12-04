import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getBooks } from '@/lib/tally/engine/books';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import { decodeTallyBytes, parseTallyXml } from '@/lib/tally/tallyxml';

export const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'tally');

export function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURES, name)));
}

export function fixtureText(name: string): string {
  return decodeTallyBytes(fixtureBytes(name)).text;
}

export async function newStore(): Promise<TallyStore> {
  const store = new TallyStore();
  await store.open(`test-${Math.random()}`, { db: memoryDb() });
  return store;
}

/** Import a fixture as a new company; returns store, companyId and the result. */
export async function importFixture(name: string, store?: TallyStore) {
  const s = store ?? (await newStore());
  const { text, encoding, bom } = decodeTallyBytes(fixtureBytes(name));
  const result = parseTallyXml(text, { books: null, fileName: name, encoding, bom });
  s.putMany(result.records);
  const companyId = result.records.find((r) => r.kind === 'company')!.id;
  return { store: s, companyId, result };
}

/** Import masters.xml, then merge daybook.xml into the same company. */
export async function importGarments() {
  const { store, companyId, result: masters } = await importFixture('masters.xml');
  const text = fixtureText('daybook.xml');
  const vouchers = parseTallyXml(text, { books: getBooks(store, companyId), fileName: 'daybook.xml' });
  store.putMany(vouchers.records);
  return { store, companyId, masters, vouchers, books: () => getBooks(store, companyId) };
}

/** Canonical form of an XML text: whitespace between tags dropped, entities left as written. */
export function normalizeXml(xml: string): string {
  return xml
    .replace(/^﻿/, '')
    .replace(/>\s+</g, '><')
    .replace(/\s+\/>/g, '/>')
    .trim();
}

/** All elements `<TAG …>…</TAG>` of a tag name (non-nested tags only). */
export function elements(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, 'g');
  return xml.match(re) ?? [];
}
