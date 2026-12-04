'use client';

/**
 * Small building blocks for the Data screens: a keyboard-driven file field for
 * TForm (Enter opens the file chooser, Space chooses again), info rows, the
 * per-kind count table of an import preview and a drop zone.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Kind } from '@/lib/tally/types';
import { PRIORITY, useKeys } from '../../core/keys';
import { FieldRow, useForm } from '../../ui/Form';
import { pickFile } from './files';
import { KIND_LABELS } from './io';

export function FileField({
  label,
  accept,
  fileName,
  onFile,
  labelWidth,
  required = true,
  testId,
}: {
  label: string;
  accept: string;
  fileName: string | null;
  onFile: (file: File) => void;
  labelWidth?: number;
  required?: boolean;
  testId?: string;
}) {
  const id = useId();
  const form = useForm();
  const ref = useRef<HTMLInputElement>(null);
  const fileRef = useRef(fileName);
  useEffect(() => {
    fileRef.current = fileName;
  });

  useEffect(() => {
    if (!form) return;
    return form.registerValidator(id, () =>
      required && !fileRef.current ? 'Choose a file first (press Enter).' : null,
    );
  }, [form, id, required]);

  const choose = () => {
    void pickFile(accept).then((file) => {
      if (file) onFile(file);
      ref.current?.focus();
    });
  };

  useKeys(
    (k) => {
      // Checked on the key rather than through a focus state, so an Enter pressed right
      // after the screen opens (focus set on mount, before a re-render) is not lost.
      if (document.activeElement !== ref.current) return false;
      if (k.combo === 'Enter') {
        if (!fileName) choose();
        else form?.next(ref.current);
        return true;
      }
      if (k.combo === 'Space' || k.combo === 'Alt+O') {
        choose();
        return true;
      }
      return false;
    },
    { priority: PRIORITY.field },
  );

  return (
    <FieldRow label={label} labelWidth={labelWidth}>
      <span className="t-ut-file">
        <input
          ref={ref}
          data-tfield={id}
          data-testid={testId}
          className="t-input"
          readOnly
          value={fileName ?? ''}
          placeholder="Press Enter to choose a file"
          aria-label={label}
          onDoubleClick={choose}
          style={{ flex: 1 }}
        />
        <button type="button" className="t-ut-btn" onMouseDown={(e) => e.preventDefault()} onClick={choose}>
          Choose file…
        </button>
      </span>
    </FieldRow>
  );
}

export function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="t-ut-info">
      {rows.map(([k, v]) => (
        <InfoRowCells key={k} k={k} v={v} />
      ))}
    </div>
  );
}

function InfoRowCells({ k, v }: { k: string; v: ReactNode }) {
  return (
    <>
      <span className="t-ut-k">{k}</span>
      <span className="t-ut-c">:</span>
      <span className="t-ut-v">{v}</span>
    </>
  );
}

/** "Ledgers 120 / Vouchers 3,400 …" table. */
export function KindCounts({
  counts,
  title = 'Records in the file',
}: {
  counts: Partial<Record<string, number>>;
  title?: string;
}) {
  const entries = Object.entries(counts).filter(([, n]) => (n ?? 0) > 0);
  if (!entries.length) return null;
  return (
    <div className="t-ut-counts" data-testid="t-import-counts">
      <div className="t-ut-head">{title}</div>
      <div className="t-ut-head t-ut-num">Count</div>
      {entries.map(([kind, n]) => (
        <CountRow key={kind} label={KIND_LABELS[kind as Kind] ?? labelOf(kind)} n={n ?? 0} />
      ))}
    </div>
  );
}

function CountRow({ label, n }: { label: string; n: number }) {
  return (
    <>
      <div>{label}</div>
      <div className="t-ut-num">{n.toLocaleString('en-IN')}</div>
    </>
  );
}

function labelOf(key: string): string {
  const s = key.replace(/([A-Z])/g, ' $1');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function Warnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <div className="t-ut-warnings" role="log" aria-label="Warnings" data-testid="t-import-warnings">
      {warnings.slice(0, 300).map((w, i) => (
        <div key={i}>{w}</div>
      ))}
      {warnings.length > 300 ? <div>… and {warnings.length - 300} more.</div> : null}
    </div>
  );
}

/** Drop a file anywhere on the zone (mouse alternative to the chooser). */
export function DropZone({ onFile, text }: { onFile: (file: File) => void; text: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`t-ut-drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      {text}
    </div>
  );
}
