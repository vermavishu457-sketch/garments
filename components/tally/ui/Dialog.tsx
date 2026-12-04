'use client';

/**
 * Modal boxes:
 *  · DialogFrame — a TallyPrime sub-screen: white box with a bold underlined
 *    heading, drawn over the dimmed (#B6BCBF) main area (F2 date, Alt+F2 period …).
 *  · ConfirmBox — the "Accept ?  Yes or No" box at the bottom-right of the main
 *    area (also "Quit ?", "Delete ?"); the screen behind is not dimmed.
 *  · AlertBox — small message box with OK.
 */
import { useState, type ReactNode } from 'react';
import { setConfirmImpl } from '../core/app';
import { PRIORITY, useKeys } from '../core/keys';

export function DialogFrame({
  title,
  children,
  width = 360,
  className = '',
  onClose,
}: {
  title?: string;
  children: ReactNode;
  width?: number;
  className?: string;
  /** Shows a ✕ button (same as Esc). */
  onClose?: () => void;
}) {
  return (
    <div className="t-dialog-backdrop is-dim">
      <div
        className={`t-dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: `max(${width}px, calc(var(--t-u) * ${Math.round(width * 1.35)}))` }}
      >
        {title || onClose ? (
          <div className="t-dialog-title">
            <span>{title}</span>
            {onClose ? <CloseButton onClick={onClose} /> : null}
          </div>
        ) : null}
        <div className="t-dialog-body">{children}</div>
      </div>
    </div>
  );
}

/** ✕ in a title strip; mouse equivalent of Esc. */
export function CloseButton({ onClick, label = 'Close (Esc)' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      className="t-close-x"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid="t-close-x"
    >
      ✕
    </button>
  );
}

/** "Accept?" → "Accept ?" (TallyPrime puts a space before the question mark). */
function tallyQuestion(q: string): string {
  return q.replace(/\s*\?$/, ' ?');
}

export function ConfirmBox({
  question,
  title,
  defaultYes = true,
  onAnswer,
}: {
  question: string;
  title?: string;
  defaultYes?: boolean;
  onAnswer: (yes: boolean) => void;
}) {
  const [yes, setYes] = useState(defaultYes);
  useKeys(
    (k) => {
      const c = k.combo.toLowerCase();
      if (c === 'y') return (onAnswer(true), true);
      if (c === 'n' || k.combo === 'Esc') return (onAnswer(false), true);
      if (k.combo === 'Enter' || k.combo === 'Space') return (onAnswer(yes), true);
      if (k.combo === 'Ctrl+A') return (onAnswer(true), true);
      if (['Left', 'Right', 'Up', 'Down', 'Tab', 'Shift+Tab'].includes(k.combo))
        return (setYes((v) => !v), true);
      return true; // swallow everything else while the box is open
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  return (
    <div className="t-confirm-layer">
      <div
        className="t-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-label={question}
        data-testid="t-confirm"
      >
        <div>
          {title ? <div className="t-confirm-title">{title}</div> : null}
          <div className="t-confirm-q">{tallyQuestion(question)}</div>
        </div>
        <div className="t-confirm-actions">
          <button
            type="button"
            className={`t-confirm-btn ${yes ? 'is-active' : ''} ${yes !== defaultYes ? 'is-toggled' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onAnswer(true)}
          >
            <span className="t-hot">Y</span>es
          </button>
          <span className="t-confirm-or">or</span>
          <button
            type="button"
            className={`t-confirm-btn ${!yes ? 'is-active' : ''} ${yes !== defaultYes ? 'is-toggled' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onAnswer(false)}
          >
            <span className="t-hot">N</span>o
          </button>
        </div>
      </div>
    </div>
  );
}

setConfirmImpl((openDialog, question, opts) =>
  openDialog<boolean>((close) => (
    <ConfirmBox
      question={question}
      title={opts?.title}
      defaultYes={opts?.defaultYes}
      onAnswer={(yes) => close(yes)}
    />
  )).then((r) => r === true),
);

/** Small message box ("OK") for errors. */
export function AlertBox({ message, onClose }: { message: string; onClose: () => void }) {
  useKeys(
    (k) => {
      if (k.combo === 'Enter' || k.combo === 'Esc' || k.combo === 'Space') onClose();
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  return (
    <div className="t-confirm-layer">
      <div className="t-confirm t-alert" role="alertdialog" aria-modal="true">
        <div className="t-confirm-q">{message}</div>
        <div className="t-confirm-actions">
          <button
            type="button"
            className="t-confirm-btn is-active"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
