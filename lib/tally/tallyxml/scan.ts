/**
 * One streaming pass over a Tally XML document: finds every data object
 * (children of TALLYMESSAGE, or known object tags in COLLECTION-style HTTP
 * responses), hands each one over as a small tree, and records the envelope
 * (everything around the objects) so export can write the same file back.
 */
import { TreeBuilder, decodeEntities, tokenize, type XNode } from './xml';

/** Object tags recognised outside a TALLYMESSAGE wrapper. */
export const OBJECT_TAGS = new Set([
  'GROUP',
  'LEDGER',
  'VOUCHERTYPE',
  'UNIT',
  'GODOWN',
  'STOCKGROUP',
  'STOCKCATEGORY',
  'STOCKITEM',
  'COSTCATEGORY',
  'COSTCENTRE',
  'CURRENCY',
  'VOUCHER',
  'BUDGET',
  'COMPANY',
  'EMPLOYEE',
  'EMPLOYEEGROUP',
  'ATTENDANCETYPE',
  'PAYHEAD',
  'SCENARIO',
  'TAXUNIT',
  'GSTREGISTRATION',
  'GSTCLASSIFICATION',
  'VOUCHERCLASS',
  'PRICELEVEL',
]);

/** Envelope sections that never hold data objects. */
const NO_OBJECTS = new Set([
  'HEADER',
  'DESC',
  'REQUESTDESC',
  'STATICVARIABLES',
  'TDL',
  'TDLMESSAGE',
  'FETCHLIST',
]);

export interface ObjectInfo {
  /** Position among all objects in the file. */
  order: number;
  /** TALLYMESSAGE index (-1 when unwrapped). */
  msg: number;
}

export interface EnvelopeScan {
  head: string;
  tail: string;
  wrapOpen: string;
  wrapClose: string;
  sep: string;
  innerBefore: string;
  innerBetween: string;
  innerAfter: string;
  newline: string;
  indent: string;
  reportName: string;
  companyName: string;
  objects: number;
  /** msg index → number of objects in it (only wrappers holding more than one). */
  multi: Map<number, number>;
  warnings: string[];
}

class Freq {
  private map = new Map<string, number>();
  add(s: string): void {
    this.map.set(s, (this.map.get(s) ?? 0) + 1);
  }
  top(fallback: string): string {
    let best = fallback;
    let n = 0;
    for (const [k, v] of this.map) {
      if (v > n) {
        best = k;
        n = v;
      }
    }
    return best;
  }
}

export function scanTallyDocument(
  src: string,
  onObject: (el: XNode, info: ObjectInfo) => void,
): EnvelopeScan {
  const warnings: string[] = [];
  const stack: string[] = [];
  let builder: TreeBuilder | null = null;
  let order = 0;
  let msg = -1;
  let firstUnitStart = -1;
  let lastUnitEnd = -1;
  let unitDepth = -1;
  let wrapper: { lastEnd: number; count: number; depth: number } | null = null;
  let objectInWrapper = false;
  let capture: 'REPORTNAME' | 'SVCURRENTCOMPANY' | null = null;
  let reportName = '';
  let companyName = '';
  const seps = new Freq();
  const wrapOpens = new Freq();
  const wrapCloses = new Freq();
  const befores = new Freq();
  const betweens = new Freq();
  const afters = new Freq();
  const multi = new Map<number, number>();
  let noObjects = 0;
  let firstObject: XNode | null = null;
  let firstObjectIndent = '';
  let warnedSections = false;

  const startUnit = (start: number) => {
    if (firstUnitStart < 0) firstUnitStart = start;
    else if (lastUnitEnd >= 0) {
      const gap = src.slice(lastUnitEnd, start);
      if (/^\s*$/.test(gap)) seps.add(gap);
      else if (!warnedSections) {
        warnedSections = true;
        warnings.push('The file has more than one data section; they are combined into one on export.');
      }
    }
  };

  const finishObject = (el: XNode) => {
    if (!firstObject) firstObject = el;
    onObject(el, { order: order++, msg: objectInWrapper ? msg : -1 });
  };

  tokenize(src, (tok) => {
    if (builder) {
      if (builder.feed(tok)) {
        const el = builder.root!;
        builder = null;
        finishObject(el);
        if (wrapper) wrapper.lastEnd = tok.end;
        else lastUnitEnd = tok.end;
      }
      return;
    }
    if (tok.t === 'open') {
      const name = tok.rawName.toUpperCase();
      if (wrapper && stack.length === wrapper.depth + 1) {
        // A data object inside TALLYMESSAGE.
        const gap = src.slice(wrapper.lastEnd, tok.start);
        if (wrapper.count === 0) {
          befores.add(gap);
          firstObjectIndent ||= gap.replace(/^[\s\S]*[\r\n]/, '');
        } else {
          betweens.add(gap);
          multi.set(msg, wrapper.count + 1);
        }
        wrapper.count++;
        objectInWrapper = true;
        builder = new TreeBuilder(src);
        if (builder.feed(tok)) {
          const el = builder.root!;
          builder = null;
          finishObject(el);
          wrapper.lastEnd = tok.end;
        }
        return;
      }
      if (name === 'TALLYMESSAGE' && !noObjects) {
        startUnit(tok.start);
        msg++;
        wrapOpens.add(src.slice(tok.start, tok.end));
        if (tok.selfClosing) {
          lastUnitEnd = tok.end;
          return;
        }
        wrapper = { lastEnd: tok.end, count: 0, depth: stack.length };
        stack.push(name);
        return;
      }
      if (!wrapper && !noObjects && OBJECT_TAGS.has(name) && (unitDepth < 0 || unitDepth === stack.length)) {
        // COLLECTION-style: objects directly in a container.
        unitDepth = stack.length;
        startUnit(tok.start);
        objectInWrapper = false;
        if (firstUnitStart === tok.start)
          firstObjectIndent = src.slice(0, tok.start).replace(/^[\s\S]*[\r\n]/, '');
        builder = new TreeBuilder(src);
        if (builder.feed(tok)) {
          const el = builder.root!;
          builder = null;
          finishObject(el);
          lastUnitEnd = tok.end;
        }
        return;
      }
      if (tok.selfClosing) return;
      stack.push(name);
      if (NO_OBJECTS.has(name)) noObjects++;
      if (name === 'REPORTNAME' || name === 'SVCURRENTCOMPANY') capture = name;
      return;
    }
    if (tok.t === 'close') {
      const name = tok.rawName.toUpperCase();
      capture = null;
      if (wrapper && name === 'TALLYMESSAGE' && stack.length === wrapper.depth + 1) {
        afters.add(src.slice(wrapper.lastEnd, tok.start));
        wrapCloses.add(src.slice(tok.start, tok.end));
        lastUnitEnd = tok.end;
        wrapper = null;
        stack.pop();
        return;
      }
      let idx = stack.length - 1;
      while (idx >= 0 && stack[idx] !== name) idx--;
      if (idx < 0) return;
      while (stack.length > idx) {
        const popped = stack.pop()!;
        if (NO_OBJECTS.has(popped)) noObjects--;
      }
      return;
    }
    if (tok.t === 'text' && capture) {
      const value = decodeEntities(src.slice(tok.start, tok.end)).trim();
      if (capture === 'REPORTNAME' && !reportName) reportName = value;
      if (capture === 'SVCURRENTCOMPANY' && !companyName) companyName = value;
    }
  });

  if (builder) {
    const el = (builder as TreeBuilder).finish(src.length);
    if (el) {
      warnings.push(
        `The file ends inside a <${el.rawName}> element (truncated file?); it was read up to the end.`,
      );
      finishObject(el);
      lastUnitEnd = src.length;
    }
  }

  const newline = src.includes('\r\n') ? '\r\n' : '\n';
  let indent = ' ';
  if (firstObject) {
    const fo = firstObject as XNode;
    const first = fo.items[0];
    if (typeof first === 'string' && /[\r\n]/.test(first)) {
      const childIndent = first.replace(/^[\s\S]*[\r\n]/, '');
      if (childIndent.startsWith(firstObjectIndent) && childIndent.length > firstObjectIndent.length) {
        indent = childIndent.slice(firstObjectIndent.length);
      }
    }
  }

  const head = firstUnitStart >= 0 ? src.slice(0, firstUnitStart) : src;
  const tail = lastUnitEnd >= 0 ? src.slice(lastUnitEnd) : '';
  return {
    head,
    tail,
    wrapOpen: wrapOpens.top(''),
    wrapClose: wrapCloses.top(''),
    sep: seps.top(newline),
    innerBefore: befores.top(newline),
    innerBetween: betweens.top(newline),
    innerAfter: afters.top(newline),
    newline,
    indent,
    reportName,
    companyName,
    objects: order,
    multi,
    warnings,
  };
}
