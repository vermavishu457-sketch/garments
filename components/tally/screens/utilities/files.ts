/**
 * Browser helpers for the data utilities: save a file, choose a file, print an
 * HTML document (Print / Save as PDF) and share a file (Web Share API with a
 * download + mailto / WhatsApp fallback).
 */

/** Save `data` as a file in the browser's Downloads. */
export function downloadFile(data: BlobPart | Blob, filename: string, mime: string): void {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** UTF-8 BOM so Excel reads ₹ and Indian names in CSV files correctly. */
export const CSV_BOM = '﻿';

/**
 * Open the file chooser. Must be called from a user gesture (a click or the
 * key handler of a keydown). Resolves with null when the chooser is closed.
 */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    let settled = false;
    const done = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

export async function readBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/** Decode text files (UTF-8 with or without BOM, UTF-16 with BOM). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.replace(/^﻿/, '');
}

/** Print a stand-alone HTML document through a hidden frame (the browser offers "Save as PDF"). */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    window.print();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const win = frame.contentWindow;
  // The frame takes the focus to print; give it back to the app afterwards, or every key
  // (Esc, Alt+G …) would go to the invisible frame until the user clicks the page.
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const giveFocusBack = () => {
    if (!document.hasFocus() || document.activeElement === frame) {
      window.focus();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      else frame.blur();
    }
  };
  const cleanup = () => {
    giveFocusBack();
    setTimeout(() => frame.remove(), 1000);
  };
  win.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    try {
      win.focus();
      win.print(); // blocks until the print box is closed (Chromium, Firefox)
    } finally {
      giveFocusBack();
      // Some browsers never fire afterprint for frames.
      setTimeout(() => frame.remove(), 60_000);
    }
  }, 50);
}

export type ShareChannel = 'email' | 'whatsapp';

/**
 * Share a file: the system share sheet when the browser can share files
 * (phones, Edge/Chrome on Windows), otherwise download it and open an e-mail
 * draft / WhatsApp with the summary text (the user attaches the downloaded file).
 * Resolves with what happened.
 */
export async function shareFile(
  file: { data: BlobPart; filename: string; mime: string },
  text: { title: string; body: string },
  channel: ShareChannel,
): Promise<'shared' | 'cancelled' | 'fallback'> {
  const f = typeof File !== 'undefined' ? new File([file.data], file.filename, { type: file.mime }) : null;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (f && typeof nav.share === 'function' && nav.canShare?.({ files: [f] })) {
    try {
      await nav.share({ files: [f], title: text.title, text: text.body });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      // Fall through to the download fallback.
    }
  }
  downloadFile(file.data, file.filename, file.mime);
  const body = `${text.body}\n\n(The file "${file.filename}" has been downloaded — please attach it.)`;
  const url =
    channel === 'whatsapp'
      ? `https://wa.me/?text=${encodeURIComponent(`${text.title}\n${body}`)}`
      : `mailto:?subject=${encodeURIComponent(text.title)}&body=${encodeURIComponent(body.slice(0, 1800))}`;
  window.open(url, channel === 'whatsapp' ? '_blank' : '_self', 'noopener');
  return 'fallback';
}

/** CSV download (with BOM for Excel). */
export function downloadCsv(text: string, filename: string): void {
  downloadFile(CSV_BOM + text, filename, 'text/csv;charset=utf-8');
}
