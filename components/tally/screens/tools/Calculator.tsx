'use client';

/**
 * TallyPrime's calculator pane (Ctrl+N, or Alt+C in an amount field): a strip at the bottom
 * of the work area, above the bottom bar. Type an expression (+ − * / % ( )), Enter shows
 * "= result" in the history; a leading operator ("*12", "+18%") continues the last result.
 * Up / Down recall earlier lines; Esc clears typed text, then returns to the screen; Ctrl+N
 * hides the pane. It takes real layout space (a grid row of .t-body), so nothing overlaps.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { evaluateExpression } from '@/lib/tally/calc';
import { PRIORITY, useKeys } from '../../core/keys';
import { CloseButton } from '../../ui/Dialog';

export interface CalcLine {
  id: number;
  expr: string;
  value: number | null;
  error?: string;
}

const NUMBER = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 });

export function formatCalc(n: number): string {
  return NUMBER.format(n);
}

export function CalculatorPane({
  history,
  onHistory,
  focusToken,
  onClose,
}: {
  history: CalcLine[];
  onHistory: (lines: CalcLine[]) => void;
  /** Changes every time the pane should take the cursor (Ctrl+N / Alt+C). */
  focusToken: number;
  /** Hide the pane and give the cursor back to the screen. */
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  /** Index into history while recalling with Up / Down (null = typing a new line). */
  const [recall, setRecall] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const last = [...history].reverse().find((l) => l.value !== null)?.value ?? null;

  useLayoutEffect(() => {
    inputRef.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history.length]);

  const calculate = () => {
    const expr = text.trim();
    if (!expr) return;
    const r = evaluateExpression(expr, last);
    const line: CalcLine = r.ok
      ? { id: nextId.current++, expr, value: r.value }
      : { id: nextId.current++, expr, value: null, error: r.error };
    onHistory([...history, line].slice(-50));
    setText('');
    setRecall(null);
  };

  const recallStep = (delta: number) => {
    if (!history.length) return;
    const from = recall ?? history.length;
    const i = Math.max(0, Math.min(history.length, from + delta));
    setRecall(i === history.length ? null : i);
    setText(i === history.length ? '' : history[i]!.expr);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Enter':
          calculate();
          return true;
        case 'Esc':
          if (text) {
            setText('');
            setRecall(null);
          } else onClose();
          return true;
        case 'Ctrl+N':
        case 'Ctrl+Q':
          onClose();
          return true;
        case 'Up':
          recallStep(-1);
          return true;
        case 'Down':
          recallStep(1);
          return true;
        case 'Tab':
        case 'Shift+Tab':
          return true;
      }
      // The pane owns the keyboard while it has the cursor: typing goes into it only.
      return false;
    },
    { active: focused, modal: true, priority: PRIORITY.dialog },
  );

  return (
    <section className="t-calc" aria-label="Calculator" data-testid="t-calc">
      <div className="t-calc-title">
        <span className="t-calc-caption">Calculator</span>
        <span className="t-calc-hint">
          <span className="t-key-ctrl">N</span>: Hide · Esc: Back to screen
        </span>
        <CloseButton onClick={onClose} label="Hide calculator (Ctrl+N)" />
      </div>
      <div className="t-calc-body">
        <div className="t-calc-history" ref={listRef} data-testid="t-calc-history">
          {history.map((l) => (
            <div key={l.id} className={`t-calc-line ${l.value === null ? 'is-error' : ''}`}>
              <span className="t-calc-expr">{l.expr}</span>
              <span className="t-calc-eq">{l.value === null ? '' : '='}</span>
              <span className="t-calc-val">{l.value === null ? l.error : formatCalc(l.value)}</span>
            </div>
          ))}
        </div>
        <div className="t-calc-entry">
          <input
            ref={inputRef}
            className="t-input t-calc-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setRecall(null);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoComplete="off"
            spellCheck={false}
            inputMode="decimal"
            aria-label="Calculator expression"
            data-testid="t-calc-input"
            placeholder={
              last === null ? 'e.g. 1500*12 or 1000+18%' : 'Start with + − * / % to use the last result'
            }
          />
          <span className="t-calc-last" data-testid="t-calc-last">
            {last === null ? (
              ''
            ) : (
              <>
                Last result: <b>{formatCalc(last)}</b>
              </>
            )}
          </span>
        </div>
      </div>
    </section>
  );
}
