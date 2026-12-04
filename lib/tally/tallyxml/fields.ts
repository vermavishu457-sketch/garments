/**
 * Field-level reading, patching and generation of Tally XML elements.
 *
 * A Field maps one value of a Tally object to one or more element paths. The same
 * definition is used to read a value (import), to compare it with the value our
 * model now holds (export), to patch it in place when it changed (only that
 * element's text is replaced), and to generate a fresh element.
 */
import {
  type GNode,
  type XNode,
  at,
  attr,
  child,
  childIndent,
  children,
  escapeText,
  gen,
  insertChild,
  removeChild,
  setText,
  textOf,
} from './xml';
import { round2 } from '../format';
import * as V from './values';

export interface WriteCtx {
  nl: string;
  /** One indentation step. */
  unit: string;
  /** `kind|old name (lower case)` → current Tally name of masters renamed since import. */
  renamed?: Map<string, string>;
}

export type FieldType = 'text' | 'ref' | 'bool' | 'amount' | 'num' | 'date' | 'days' | 'lines' | 'raw';

export type T = Record<string, unknown>;

export interface Field {
  key: string;
  /** Element paths, preferred (used when creating) first. */
  paths: string[];
  type: FieldType;
  /** Item tag inside a `.LIST` for 'lines' (e.g. ADDRESS). */
  item?: string;
  /** Value when no path exists in the element (bools default to false). */
  def?: unknown;
  /** Include in freshly generated XML (when non-empty / true / non-zero). */
  gen?: boolean;
  /** Always include in fresh XML even when empty/false. */
  always?: boolean;
  /** Custom formatting (e.g. quantities need the unit). */
  fmt?: (v: unknown, t: T) => string;
  /** Custom equality. */
  eq?: (a: unknown, b: unknown) => boolean;
  /** Custom reader. */
  get?: (el: XNode) => unknown;
  /** Custom writer (patch). Return true when handled. */
  set?: (el: XNode, v: unknown, t: T, ctx: WriteCtx) => void;
}

export function F(key: string, paths: string | string[], type: FieldType, extra: Partial<Field> = {}): Field {
  return { key, paths: Array.isArray(paths) ? paths : [paths], type, gen: true, ...extra };
}

/* ------------------------------------------------------------------ read --- */

function firstNode(el: XNode, paths: string[]): XNode | undefined {
  for (const p of paths) {
    const n = at(el, p);
    if (n) return n;
  }
  return undefined;
}

export function readField(el: XNode, f: Field): unknown {
  if (f.get) return f.get(el);
  if (f.type === 'lines') {
    const list = firstNode(el, f.paths);
    if (!list) return [];
    return children(list, f.item!).map((n) => textOf(n).replace(/\s+$/, ''));
  }
  let node: XNode | undefined;
  for (const p of f.paths) {
    const n = at(el, p);
    if (n && (textOf(n).trim() || !node)) {
      node = n;
      if (textOf(n).trim()) break;
    }
  }
  if (!node) return f.def ?? defaultOf(f.type);
  const s = textOf(node);
  switch (f.type) {
    case 'text':
      return V.clean(s);
    case 'raw':
      return s;
    case 'ref':
      return V.cleanParent(s);
    case 'bool':
      return s.trim() ? V.yes(s) : (f.def ?? false);
    case 'amount':
      return V.parseTallyAmount(s);
    case 'num':
      return V.parseTallyNumber(s);
    case 'date':
      return V.parseTallyDate(s);
    case 'days':
      return V.parseDays(s) ?? 0;
    default:
      return s;
  }
}

function defaultOf(type: FieldType): unknown {
  switch (type) {
    case 'bool':
      return false;
    case 'amount':
    case 'num':
    case 'days':
      return 0;
    case 'lines':
      return [];
    default:
      return '';
  }
}

export function readFields(el: XNode, fields: Field[], into: T = {}): T {
  for (const f of fields) into[f.key] = readField(el, f);
  return into;
}

/* --------------------------------------------------------------- compare --- */

export function fieldEq(f: Field, a: unknown, b: unknown): boolean {
  if (f.eq) return f.eq(a, b);
  switch (f.type) {
    case 'bool':
      return Boolean(a) === Boolean(b);
    case 'amount':
      return round2(Number(a || 0)) === round2(Number(b || 0));
    case 'num':
    case 'days':
      return Math.abs(Number(a || 0) - Number(b || 0)) < 1e-9;
    case 'ref':
      return (
        String(a ?? '')
          .trim()
          .toLowerCase() ===
        String(b ?? '')
          .trim()
          .toLowerCase()
      );
    case 'lines':
      return linesKey(a) === linesKey(b);
    default:
      return String(a ?? '').trim() === String(b ?? '').trim();
  }
}

function linesKey(v: unknown): string {
  return (Array.isArray(v) ? v : String(v ?? '').split('\n'))
    .map((s) => String(s).trim())
    .filter(Boolean)
    .join('\n');
}

export function fmtField(f: Field, v: unknown, t: T): string {
  if (f.fmt) return f.fmt(v, t);
  switch (f.type) {
    case 'bool':
      return V.yesNo(Boolean(v));
    case 'amount':
      return V.fmtTallyAmount(Number(v || 0));
    case 'num':
      return v ? V.fmtTallyNumber(Number(v)) : '';
    case 'days':
      return v ? `${Number(v)} Days` : '';
    case 'date':
      return V.fmtTallyDate(String(v ?? ''));
    default:
      return String(v ?? '');
  }
}

function isEmptyValue(f: Field, v: unknown): boolean {
  if (f.type === 'bool') return !v;
  if (f.type === 'lines') return linesKey(v) === '';
  if (f.type === 'amount' || f.type === 'num' || f.type === 'days') return !Number(v);
  return String(v ?? '').trim() === '';
}

/* ----------------------------------------------------------------- patch --- */

/** Patch every field whose value changed. Returns the keys that were written. */
export function patchFields(el: XNode, fields: Field[], oldT: T, newT: T, ctx: WriteCtx): string[] {
  const changed: string[] = [];
  for (const f of fields) {
    if (fieldEq(f, oldT[f.key], newT[f.key])) continue;
    writeField(el, f, newT[f.key], newT, ctx);
    changed.push(f.key);
  }
  return changed;
}

export function writeField(el: XNode, f: Field, v: unknown, t: T, ctx: WriteCtx): void {
  if (f.set) {
    f.set(el, v, t, ctx);
    return;
  }
  if (f.type === 'lines') {
    const lines = (Array.isArray(v) ? v : String(v ?? '').split('\n'))
      .map((s) => String(s))
      .filter((s) => s.trim());
    const list = firstNode(el, f.paths);
    if (list) {
      for (const old of children(list, f.item!)) removeChild(list, old);
      const ws = childIndent(list, ctx.unit, ctx.nl);
      for (const line of lines) insertChild(list, `<${f.item}>${escapeText(line)}</${f.item}>`, ws, ctx.nl);
      return;
    }
    if (!lines.length) return;
    ensurePath(el, f.paths[0]!, ctx, {
      tag: lastSeg(f.paths[0]!),
      attrs: [['TYPE', 'String']],
      children: lines.map((line) => ({ tag: f.item!, text: line })),
    });
    return;
  }
  const s = fmtField(f, v, t);
  for (const p of f.paths) {
    const n = at(el, p);
    if (n) {
      setText(n, s);
      return;
    }
  }
  if (isEmptyValue(f, v) && f.type !== 'bool') return;
  ensurePath(el, f.paths[0]!, ctx, { tag: lastSeg(f.paths[0]!), text: s });
}

function lastSeg(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1]!;
}

/** Create `path` (intermediate elements included) and put `leaf` at its end. */
export function ensurePath(el: XNode, path: string, ctx: WriteCtx, leaf: GNode): void {
  const parts = path.split('/');
  let cur = el;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = child(cur, parts[i]!);
    if (!next) {
      // Build the rest as one generated subtree.
      let node: GNode = leaf;
      for (let j = parts.length - 2; j >= i; j--) node = { tag: parts[j]!, children: [node] };
      appendGenerated(cur, node, ctx);
      return;
    }
    cur = next;
  }
  appendGenerated(cur, leaf, ctx);
}

/** Append a generated element as the last scalar-ish child (before LANGUAGENAME.LIST / trailing lists). */
export function appendGenerated(parent: XNode, node: GNode, ctx: WriteCtx, before?: XNode): void {
  const ws = childIndent(parent, ctx.unit, ctx.nl);
  const indent = ws.replace(/^[\r\n]+/, '');
  const raw = gen(node, indent, ctx.unit, ctx.nl);
  let anchor = before;
  if (!anchor && !node.tag.endsWith('.LIST')) {
    anchor = child(parent, 'LANGUAGENAME.LIST');
  }
  insertChild(parent, raw, ws, ctx.nl, anchor);
}

/* --------------------------------------------------------------- generate --- */

export function genFields(fields: Field[], t: T): GNode[] {
  const out: GNode[] = [];
  const nested = new Map<string, GNode>();
  for (const f of fields) {
    if (!f.gen) continue;
    const v = t[f.key];
    if (!f.always && isEmptyValue(f, v)) continue;
    const path = f.paths[0]!;
    let node: GNode;
    if (f.type === 'lines') {
      const lines = (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(String).filter((s) => s.trim());
      node = {
        tag: lastSeg(path),
        attrs: [['TYPE', 'String']],
        children: lines.map((line) => ({ tag: f.item!, text: line })),
      };
    } else node = { tag: lastSeg(path), text: fmtField(f, v, t) };
    const parts = path.split('/');
    if (parts.length === 1) out.push(node);
    else {
      // Group fields sharing a parent list (e.g. LEDGSTREGDETAILS.LIST/*).
      const key = parts.slice(0, -1).join('/');
      let parent = nested.get(key);
      if (!parent) {
        parent = { tag: parts[parts.length - 2]!, children: [] };
        nested.set(key, parent);
        let top: GNode = parent;
        for (let j = parts.length - 3; j >= 0; j--) top = { tag: parts[j]!, children: [top] };
        out.push(top);
      }
      parent.children!.push(node);
    }
  }
  return out;
}

/* ----------------------------------------------------------------- names --- */

/** Name and aliases: NAME.LIST (or LANGUAGENAME.LIST/NAME.LIST), else the NAME attribute. */
export function readNames(el: XNode): { name: string; aliases: string[] } {
  const list = at(el, 'NAME.LIST') ?? at(el, 'LANGUAGENAME.LIST/NAME.LIST');
  const names = list
    ? children(list, 'NAME')
        .map((n) => textOf(n).trim())
        .filter(Boolean)
    : [];
  const a = attr(el, 'NAME')?.trim();
  const name = names[0] ?? a ?? textOf(child(el, 'NAME')).trim();
  return { name: name ?? '', aliases: names.slice(1) };
}

/** Rename / change the first alias. The NAME attribute keeps the old name (Tally identifies the master by it). */
export function writeNames(el: XNode, name: string, alias: string | undefined, ctx: WriteCtx): void {
  const cur = readNames(el);
  const list = at(el, 'NAME.LIST') ?? at(el, 'LANGUAGENAME.LIST/NAME.LIST');
  const wantAliases = [...cur.aliases];
  if ((alias ?? '') !== (cur.aliases[0] ?? '')) {
    if (alias) wantAliases[0] = alias;
    else wantAliases.shift();
  }
  const want = [name, ...wantAliases];
  if (list) {
    const els = children(list, 'NAME');
    const ws = childIndent(list, ctx.unit, ctx.nl);
    want.forEach((n, i) => {
      const e = els[i];
      if (e) {
        if (textOf(e).trim() !== n) setText(e, n);
      } else insertChild(list, `<NAME>${escapeText(n)}</NAME>`, ws, ctx.nl);
    });
    for (let i = want.length; i < els.length; i++) removeChild(list, els[i]!);
    return;
  }
  if (cur.name === name && wantAliases.length === 0) return;
  appendGenerated(el, nameListNode(want), ctx);
}

export function nameListNode(names: string[]): GNode {
  return {
    tag: 'NAME.LIST',
    attrs: [['TYPE', 'String']],
    children: names.map((n) => ({ tag: 'NAME', text: n })),
  };
}

/** TallyPrime writes names inside LANGUAGENAME.LIST at the end of a master. */
export function languageNameNode(names: string[]): GNode {
  return { tag: 'LANGUAGENAME.LIST', children: [nameListNode(names), { tag: 'LANGUAGEID', text: ' 1033' }] };
}
