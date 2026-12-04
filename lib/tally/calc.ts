/**
 * TallyPrime calculator arithmetic (Ctrl+N calculator pane and in-field calculation).
 *
 *   evaluateExpression('1500*12')      → 18000
 *   evaluateExpression('1000+18%')     → 1180     (a + b% = a + a × b / 100, like a desk calculator)
 *   evaluateExpression('1000-10%')     → 900
 *   evaluateExpression('2500*18%')     → 450      (a × b% = a × b / 100)
 *   evaluateExpression('(100+50)/3')   → 50
 *   evaluateExpression('*2', 50)       → 100      (a leading operator continues the last result)
 *
 * No eval(): a small recursive-descent parser over + − × ÷ % ( ). Commas (Indian grouping)
 * and spaces are ignored; "x", "×" and "÷" are accepted as × and ÷.
 */
import { parseAmount, parseQty, roundTo } from './format';

export type CalcResult = { ok: true; value: number } | { ok: false; error: string };

/** Floating noise (0.1 + 0.2) is rounded away at 10 decimals. */
function clean(n: number): number {
  const r = roundTo(n, 10);
  return Object.is(r, -0) ? 0 : r;
}

/** Normalise the operators people type (x × ÷ −) and drop spaces / thousands commas. */
export function normaliseExpression(expr: string): string {
  return expr
    .replace(/[\s,]+/g, '')
    .replace(/[x×X]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-');
}

/** True when the text is an arithmetic expression (has an operator after the first character, %, or brackets). */
export function isExpression(text: string): boolean {
  const s = normaliseExpression(text);
  if (!s || /[^0-9+\-*/().%]/.test(s)) return false;
  return /[%()]/.test(s) || /.[+\-*/]/.test(s);
}

/**
 * Evaluate an expression. `last` (the previous result) is used when the text starts with a
 * binary operator ("*2", "+500", "/4", "%" …), like the TallyPrime calculator.
 */
export function evaluateExpression(expr: string, last?: number | null): CalcResult {
  let s = normaliseExpression(expr);
  if (!s) return { ok: false, error: 'Nothing to calculate' };
  if (/[^0-9+\-*/().%]/.test(s)) return { ok: false, error: 'Use digits and + - * / % ( ) only' };
  if (last !== undefined && last !== null && /^[+*/%]/.test(s)) s = `${last}${s}`;

  let pos = 0;
  let divZero = false;
  const peek = () => s[pos];

  // A term reports whether it was a bare percentage ("18%"), so a + b% / a − b% can apply it to a.
  function parseExpr(): number | null {
    const first = parseTerm();
    if (first === null) return null;
    let left = first.value;
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const right = parseTerm();
      if (right === null) return null;
      const amount = right.pct ? left * right.value : right.value;
      left = op === '+' ? left + amount : left - amount;
    }
    return left;
  }

  function parseTerm(): { value: number; pct: boolean } | null {
    const first = parsePostfix();
    if (first === null) return null;
    let value = first.value;
    let pct = first.pct;
    while (peek() === '*' || peek() === '/') {
      const op = s[pos++];
      const right = parsePostfix();
      if (right === null) return null;
      if (op === '/' && right.value === 0) {
        divZero = true;
        return null;
      }
      value = op === '*' ? value * right.value : value / right.value;
      pct = false;
    }
    return { value, pct };
  }

  /** A factor with optional trailing % (18% → 0.18, flagged as a percentage). */
  function parsePostfix(): { value: number; pct: boolean } | null {
    const f = parseFactor();
    if (f === null) return null;
    let value = f;
    let pct = false;
    while (peek() === '%') {
      pos++;
      value /= 100;
      pct = true;
    }
    return { value, pct };
  }

  function parseFactor(): number | null {
    if (peek() === '-') {
      pos++;
      const f = parseFactor();
      return f === null ? null : -f;
    }
    if (peek() === '+') {
      pos++;
      return parseFactor();
    }
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (v === null) return null;
      // A missing closing bracket at the very end is forgiven, like a desk calculator.
      if (peek() === ')') pos++;
      else if (pos < s.length) return null;
      return v;
    }
    const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    return Number(m[0]);
  }

  const value = parseExpr();
  if (divZero) return { ok: false, error: 'Cannot divide by zero' };
  if (value === null || pos !== s.length || !Number.isFinite(value))
    return { ok: false, error: 'Invalid expression' };
  return { ok: true, value: clean(value) };
}

/**
 * Amount field text → value. Plain amounts (and every expression without %) parse exactly
 * like `parseAmount` (Dr/Cr suffix, commas, + − × ÷ and brackets); a "%" uses calculator
 * percentages, so "1000+18%" is 1180 and "2500*18%" is 450.
 */
export function parseAmountExpression(input: string): number | null {
  if (!input.includes('%')) return parseAmount(input);
  const raw = input.trim();
  let sign = 1;
  let expr = raw;
  const drcr = /\s*(dr|cr)\.?$/i.exec(expr);
  if (drcr) {
    sign = drcr[1]!.toLowerCase() === 'cr' ? -1 : 1;
    expr = expr.slice(0, drcr.index);
  }
  const r = evaluateExpression(expr);
  return r.ok ? roundTo(r.value * sign, 2) : null;
}

/**
 * Quantity / number field text → value. Without % or brackets it is exactly `parseQty`
 * ("12", "12 pcs", "1500*12"); with them the calculator evaluates the whole text.
 */
export function parseQtyExpression(input: string): number | null {
  if (!/[%()]/.test(input)) return parseQty(input);
  const r = evaluateExpression(input);
  return r.ok ? r.value : null;
}

/** Calculator display of a result: Indian grouping is left to the caller; this trims float tails. */
export function formatCalcValue(n: number): string {
  if (!Number.isFinite(n)) return '';
  const fixed = clean(n);
  return String(fixed);
}
