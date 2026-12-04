/**
 * A tolerant, fidelity-preserving XML scanner for Tally files.
 *
 * Tally's XML is not always well-formed XML 1.0 (`&#4;` control characters,
 * unescaped characters from old exports, mismatched tags from TDL customisations),
 * so DOMParser is not an option. This scanner:
 *   · never throws — unknown constructs are kept as raw text;
 *   · keeps every element's exact source text, so an element nobody touched is
 *     written back byte-for-byte, and an edited element only changes where edited;
 *   · works on one object (LEDGER, VOUCHER …) at a time, so 50 MB files never
 *     build one giant tree.
 */

/** Content of an element: child elements and raw (still escaped) text runs. */
export type XItem = XNode | string;

export interface XNode {
  /** Upper-cased tag name (UDF:FOO stays UDF:FOO). */
  name: string;
  /** Tag name as written. */
  rawName: string;
  /** Start tag text, e.g. `<LEDGER NAME="Cash" RESERVEDNAME="">`. */
  startTag: string;
  /** `</LEDGER>`, or '' for a self-closing element. */
  closeTag: string;
  items: XItem[];
  parent: XNode | null;
  /** Source text of the whole element (valid while !dirty). */
  raw: string;
  /** Changed since parsing: serialise from parts instead of `raw`. */
  dirty: boolean;
  /** Lazily built first-child-by-name index (big elements only); cleared on change. */
  idx?: Map<string, XNode>;
}

/* ------------------------------------------------------------------ entities */

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return m;
      return String.fromCodePoint(code);
    }
    return NAMED[body] ?? m;
  });
}

/** Escape text content the way Tally writes it (CR/LF as character references, control chars as &#N;). */
export function escapeText(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const c = ch.charCodeAt(0);
    if (ch === '&') out += '&amp;';
    else if (ch === '<') out += '&lt;';
    else if (ch === '>') out += '&gt;';
    else if (c === 13) out += '&#13;';
    else if (c === 10) out += '&#10;';
    else if (c < 32 && c !== 9) out += `&#${c};`;
    else out += ch;
  }
  return out;
}

export function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

/** Decoded text of a raw text run (handles CDATA and comments). */
function decodeRaw(raw: string): string {
  if (raw.indexOf('<') < 0) return decodeEntities(raw);
  let out = '';
  let pos = 0;
  while (pos < raw.length) {
    const lt = raw.indexOf('<', pos);
    if (lt < 0) {
      out += decodeEntities(raw.slice(pos));
      break;
    }
    out += decodeEntities(raw.slice(pos, lt));
    if (raw.startsWith('<![CDATA[', lt)) {
      const end = raw.indexOf(']]>', lt + 9);
      out += raw.slice(lt + 9, end < 0 ? raw.length : end);
      pos = end < 0 ? raw.length : end + 3;
    } else if (raw.startsWith('<!--', lt)) {
      const end = raw.indexOf('-->', lt + 4);
      pos = end < 0 ? raw.length : end + 3;
    } else {
      const end = raw.indexOf('>', lt);
      pos = end < 0 ? raw.length : end + 1;
    }
  }
  return out;
}

/* --------------------------------------------------------------- tokenizer -- */

export type Token =
  | { t: 'text'; start: number; end: number }
  | { t: 'open'; start: number; end: number; rawName: string; selfClosing: boolean }
  | { t: 'close'; start: number; end: number; rawName: string }
  | { t: 'other'; start: number; end: number };

/** Find the `>` that ends a start tag, skipping quoted attribute values. */
function tagEnd(src: string, from: number): number {
  let gt = src.indexOf('>', from);
  if (gt < 0) return -1;
  // Fast path: no quotes before '>'.
  const q = src.slice(from, gt);
  if (q.indexOf('"') < 0 && q.indexOf("'") < 0) return gt;
  let quote = '';
  for (let i = from; i < src.length; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
    else if (c === '<' && i > from) {
      // A new tag starts: the previous one was never closed.
      return i - 1;
    }
  }
  gt = src.indexOf('>', from);
  return gt;
}

const NAME_END = /[\s/>]/;

function readName(src: string, from: number): string {
  let i = from;
  while (i < src.length && !NAME_END.test(src[i]!)) i++;
  return src.slice(from, i);
}

/**
 * Walk tokens of `src` between `from` and `to`, calling `visit` for each. Text
 * tokens cover everything between tags (whitespace included).
 */
export function tokenize(src: string, visit: (tok: Token) => void, from = 0, to = src.length): void {
  let pos = from;
  while (pos < to) {
    const lt = src.indexOf('<', pos);
    if (lt < 0 || lt >= to) {
      visit({ t: 'text', start: pos, end: to });
      return;
    }
    if (lt > pos) visit({ t: 'text', start: pos, end: lt });
    const next = src.charCodeAt(lt + 1);
    if (next === 33 /* ! */) {
      let end: number;
      if (src.startsWith('<!--', lt)) end = src.indexOf('-->', lt + 4) + 3;
      else if (src.startsWith('<![CDATA[', lt)) {
        end = src.indexOf(']]>', lt + 9) + 3;
        if (end < 3) end = to;
        visit({ t: 'text', start: lt, end });
        pos = end;
        continue;
      } else end = src.indexOf('>', lt) + 1;
      if (end <= 0) end = to;
      visit({ t: 'other', start: lt, end });
      pos = end;
    } else if (next === 63 /* ? */) {
      let end = src.indexOf('?>', lt + 2) + 2;
      if (end < 2) end = to;
      visit({ t: 'other', start: lt, end });
      pos = end;
    } else if (next === 47 /* / */) {
      let end = src.indexOf('>', lt + 2);
      if (end < 0) end = to - 1;
      visit({ t: 'close', start: lt, end: end + 1, rawName: src.slice(lt + 2, end).trim() });
      pos = end + 1;
    } else {
      const rawName = readName(src, lt + 1);
      if (!rawName) {
        // A stray '<' in text (old exports): treat as text.
        visit({ t: 'text', start: lt, end: lt + 1 });
        pos = lt + 1;
        continue;
      }
      let end = tagEnd(src, lt + 1 + rawName.length);
      if (end < 0) end = to - 1;
      visit({ t: 'open', start: lt, end: end + 1, rawName, selfClosing: src.charCodeAt(end - 1) === 47 });
      pos = end + 1;
    }
  }
}

/* --------------------------------------------------------------- tree build -- */

interface Frame {
  node: XNode;
  start: number;
}

/**
 * Incremental tree builder: feed tokens of ONE element (its start tag first);
 * returns the finished element when its close tag (or EOF) arrives.
 */
export class TreeBuilder {
  private stack: Frame[] = [];
  root: XNode | null = null;
  rootStart = 0;
  constructor(private readonly src: string) {}

  get open(): boolean {
    return this.stack.length > 0;
  }

  /** Returns true when the root element just closed. */
  feed(tok: Token): boolean {
    const src = this.src;
    const top = this.stack[this.stack.length - 1];
    if (tok.t === 'open') {
      const node: XNode = {
        name: tok.rawName.toUpperCase(),
        rawName: tok.rawName,
        startTag: src.slice(tok.start, tok.end),
        closeTag: '',
        items: [],
        parent: top ? top.node : null,
        raw: '',
        dirty: false,
      };
      if (top) top.node.items.push(node);
      else {
        this.root = node;
        this.rootStart = tok.start;
      }
      if (tok.selfClosing) {
        node.raw = node.startTag;
        return !top;
      }
      this.stack.push({ node, start: tok.start });
      return false;
    }
    if (!top) return false;
    if (tok.t === 'close') {
      const name = tok.rawName.toUpperCase();
      // Find the matching open element (tolerate mismatches).
      let idx = this.stack.length - 1;
      while (idx >= 0 && this.stack[idx]!.node.name !== name) idx--;
      if (idx < 0) {
        top.node.items.push(src.slice(tok.start, tok.end)); // stray close tag: keep as text
        return false;
      }
      while (this.stack.length - 1 > idx) {
        // Unclosed children: close them where they are.
        const f = this.stack.pop()!;
        f.node.raw = src.slice(f.start, tok.start);
      }
      const f = this.stack.pop()!;
      f.node.closeTag = src.slice(tok.start, tok.end);
      f.node.raw = src.slice(f.start, tok.end);
      return this.stack.length === 0;
    }
    top.node.items.push(src.slice(tok.start, tok.end));
    return false;
  }

  /** Close everything still open (truncated input). */
  finish(end: number): XNode | null {
    while (this.stack.length) {
      const f = this.stack.pop()!;
      f.node.raw = this.src.slice(f.start, end);
      f.node.dirty = true;
    }
    return this.root;
  }
}

/** Parse one element (or the first element) of `src`. */
export function parseElement(src: string): XNode | null {
  const b = new TreeBuilder(src);
  let done = false;
  let root: XNode | null = null;
  tokenize(src, (tok) => {
    if (done) return;
    if (!b.open && tok.t !== 'open') return;
    if (b.feed(tok)) {
      done = true;
      root = b.root;
    }
  });
  return root ?? b.finish(src.length);
}

/* ---------------------------------------------------------------- reading --- */

export function children(node: XNode, name?: string): XNode[] {
  const out: XNode[] = [];
  for (const it of node.items) if (typeof it !== 'string' && (!name || it.name === name)) out.push(it);
  return out;
}

export function child(node: XNode, name: string): XNode | undefined {
  const items = node.items;
  if (items.length > 16) {
    let idx = node.idx;
    if (!idx) {
      idx = new Map();
      for (const it of items) if (typeof it !== 'string' && !idx.has(it.name)) idx.set(it.name, it);
      node.idx = idx;
    }
    return idx.get(name);
  }
  for (const it of items) if (typeof it !== 'string' && it.name === name) return it;
  return undefined;
}

const pathCache = new Map<string, string[]>();

/** Follow a path like `LEDGSTREGDETAILS.LIST/GSTIN`. */
export function at(node: XNode, path: string): XNode | undefined {
  let cur: XNode | undefined = node;
  let parts = pathCache.get(path);
  if (!parts) pathCache.set(path, (parts = path.split('/')));
  for (const part of parts) {
    if (!cur) return undefined;
    cur = child(cur, part);
  }
  return cur;
}

/** Decoded text content of an element (own text only, children ignored). */
export function textOf(node: XNode | undefined): string {
  if (!node) return '';
  let out = '';
  for (const it of node.items) if (typeof it === 'string') out += decodeRaw(it);
  return out;
}

/** Text at a path ('' when missing). */
export function textAt(node: XNode, path: string): string {
  return textOf(at(node, path));
}

/** First non-empty text among several paths. */
export function firstText(node: XNode, paths: string[]): string {
  for (const p of paths) {
    const t = textAt(node, p);
    if (t.trim()) return t;
  }
  return '';
}

export function attrs(node: XNode): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  const re = /([^\s=/<>"']+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  const body = node.startTag.slice(1 + node.rawName.length);
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out.push({ name: m[1]!, value: decodeEntities(m[3] ?? m[4] ?? '') });
  return out;
}

export function attr(node: XNode, name: string): string | undefined {
  const upper = name.toUpperCase();
  for (const a of attrs(node)) if (a.name.toUpperCase() === upper) return a.value;
  return undefined;
}

/* ---------------------------------------------------------------- writing --- */

export function serialize(node: XNode): string {
  if (!node.dirty) return node.raw;
  let out = node.startTag;
  for (const it of node.items) out += typeof it === 'string' ? it : serialize(it);
  return out + node.closeTag;
}

export function markDirty(node: XNode | null): void {
  if (node) node.idx = undefined;
  // Invariant: a dirty node's ancestors are dirty too.
  for (let n = node; n && !n.dirty; n = n.parent) n.dirty = true;
}

/** Set (or add/remove) an attribute on the start tag, keeping the rest of the tag as written. */
export function setAttr(node: XNode, name: string, value: string | null): void {
  const upper = name.toUpperCase();
  const tag = node.startTag;
  const re = /([^\s=/<>"']+)(\s*=\s*)("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  const offset = 1 + node.rawName.length;
  const body = tag.slice(offset);
  while ((m = re.exec(body))) {
    if (m[1]!.toUpperCase() !== upper) continue;
    const start = offset + m.index;
    const end = start + m[0].length;
    if (value === null) {
      // Remove with its leading whitespace.
      let s = start;
      while (s > offset && /\s/.test(tag[s - 1]!)) s--;
      node.startTag = tag.slice(0, s) + tag.slice(end);
    } else {
      if (decodeEntities(m[4] ?? m[5] ?? '') === value) return;
      node.startTag = `${tag.slice(0, start)}${m[1]}${m[2]}"${escapeAttr(value)}"${tag.slice(end)}`;
    }
    markDirty(node);
    return;
  }
  if (value === null) return;
  const close = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1;
  node.startTag = `${tag.slice(0, close).replace(/\s+$/, '')} ${name}="${escapeAttr(value)}"${tag.slice(close)}`;
  markDirty(node);
}

/** Replace the text content of a leaf element. */
export function setText(node: XNode, value: string): void {
  if (textOf(node) === value && children(node).length === 0) return;
  node.items = value ? [escapeText(value)] : [];
  if (!node.closeTag) {
    // `<PARENT/>` → `<PARENT>value</PARENT>`
    if (!value) return;
    node.startTag = node.startTag.replace(/\s*\/>$/, '>');
    node.closeTag = `</${node.rawName}>`;
  }
  markDirty(node);
}

/** Whitespace that precedes child elements of `node` (its children's indentation). */
export function childIndent(node: XNode, indentUnit: string, nl: string): string {
  for (let i = node.items.length - 1; i >= 0; i--) {
    const it = node.items[i]!;
    if (typeof it !== 'string' && i > 0) {
      const prev = node.items[i - 1];
      if (typeof prev === 'string' && /^\s+$/.test(prev)) return prev;
    }
  }
  return nl + indentOf(node) + indentUnit;
}

/** Indentation (spaces after the last newline) before `node` in its parent. */
export function indentOf(node: XNode): string {
  const p = node.parent;
  if (!p) return '';
  const idx = p.items.indexOf(node);
  const prev = idx > 0 ? p.items[idx - 1] : undefined;
  if (typeof prev === 'string') {
    const m = /[^\S\r\n]*$/.exec(prev);
    if (m && /[\r\n]/.test(prev)) return m[0];
  }
  return '';
}

/** Whitespace before the parent's close tag (after the last child). */
function closingWhitespace(node: XNode, nl: string): string {
  return nl + indentOf(node);
}

/**
 * Insert raw element text as a child. `before` = an existing child to insert in
 * front of (undefined → append at the end). Keeps the indentation style.
 */
export function insertChild(node: XNode, rawElement: string, ws: string, nl: string, before?: XNode): void {
  if (!node.closeTag) {
    node.startTag = node.startTag.replace(/\s*\/>$/, '>');
    node.closeTag = `</${node.rawName}>`;
    node.items = [ws, rawElement, closingWhitespace(node, nl)];
    markDirty(node);
    return;
  }
  if (before) {
    const idx = node.items.indexOf(before);
    if (idx >= 0) {
      node.items.splice(idx, 0, rawElement, ws);
      markDirty(node);
      return;
    }
  }
  // Append after the last element child, before trailing whitespace.
  let lastEl = -1;
  for (let i = node.items.length - 1; i >= 0; i--) {
    if (typeof node.items[i] !== 'string') {
      lastEl = i;
      break;
    }
  }
  if (lastEl < 0) {
    const hasText = node.items.some((it) => typeof it === 'string' && it.trim());
    if (hasText) node.items.push(rawElement);
    else node.items = [ws, rawElement, closingWhitespace(node, nl)];
  } else node.items.splice(lastEl + 1, 0, ws, rawElement);
  markDirty(node);
}

/** Remove a child element together with the whitespace in front of it. */
export function removeChild(node: XNode, el: XNode): void {
  const idx = node.items.indexOf(el);
  if (idx < 0) return;
  const prev = node.items[idx - 1];
  if (idx > 0 && typeof prev === 'string' && /^\s*$/.test(prev)) node.items.splice(idx - 1, 2);
  else node.items.splice(idx, 1);
  markDirty(node);
}

/** Replace a child element with raw text (a regenerated element). */
export function replaceChild(node: XNode, el: XNode, raw: string): void {
  const idx = node.items.indexOf(el);
  if (idx < 0) return;
  node.items[idx] = raw;
  markDirty(node);
}

/* ------------------------------------------------------------- generation --- */

/** A tiny element description used to generate fresh Tally XML. */
export interface GNode {
  tag: string;
  attrs?: [string, string][];
  /** Text content (escaped on output). '' → `<TAG/>`. */
  text?: string;
  children?: (GNode | null | undefined | false)[];
}

export function gen(node: GNode, indent: string, unit: string, nl: string): string {
  const a = (node.attrs ?? []).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  const kids = (node.children ?? []).filter(Boolean) as GNode[];
  if (kids.length) {
    const inner = kids.map((k) => nl + indent + unit + gen(k, indent + unit, unit, nl)).join('');
    return `<${node.tag}${a}>${inner}${nl}${indent}</${node.tag}>`;
  }
  if (node.children && !node.text) return `<${node.tag}${a}>${nl}${indent}</${node.tag}>`;
  if (!node.text) return `<${node.tag}${a}/>`;
  return `<${node.tag}${a}>${escapeText(node.text)}</${node.tag}>`;
}
