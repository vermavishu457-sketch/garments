'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { readEditorMessage, type PreviewMessage } from './protocol';

/**
 * Tiny client bridge rendered on the draft-preview page.
 *
 *  · Inside the editor's iframe: listens for "refresh" (→ router.refresh(), which
 *    re-renders the server components from the latest draft and keeps the scroll
 *    position) and "select" (outline + scroll to the block); reports clicks on a
 *    block back to the editor. Links and form submits are blocked so the canvas
 *    never navigates away from the page being edited.
 *  · Opened directly (shareable link): shows a small "draft preview" bar instead.
 */
const noopSubscribe = () => () => {};
const isFramed = () => window.parent !== window;

const BASE_CSS = `
[data-block-id]{cursor:pointer}
[data-block-id]:hover::after{content:"";position:absolute;inset:0;border:2px dashed rgba(37,99,235,.75);pointer-events:none;z-index:40}
`;

function selectedCss(id: string): string {
  const safe = id.replace(/["\\]/g, '\\$&');
  return `[data-block-id="${safe}"]::after{content:"";position:absolute;inset:0;border:3px solid #2563eb !important;pointer-events:none;z-index:41}`;
}

function findBlock(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
}

export function PreviewBridge({
  label,
  exitHref,
  showExit,
}: {
  /** e.g. "Draft preview · About us" */
  label: string;
  exitHref: string;
  /** only links opened with a share token can "exit"; staff simply close the tab */
  showExit: boolean;
}) {
  const router = useRouter();
  const framed = useSyncExternalStore(noopSubscribe, isFramed, () => false);
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  /** block to scroll to once it exists (a new block appears only after the next refresh) */
  const pendingScroll = useRef<string | null>(null);

  useEffect(() => {
    if (!framed) return;
    const origin = window.location.origin;
    const post = (message: PreviewMessage) => window.parent.postMessage(message, origin);

    const scrollTo = (id: string) => {
      const element = findBlock(id);
      if (!element) {
        pendingScroll.current = id;
        return;
      }
      pendingScroll.current = null;
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent) return;
      const message = readEditorMessage(event.data);
      if (!message) return;
      if (message.type === 'refresh') {
        startRefresh(() => router.refresh());
      } else {
        setSelected(message.id);
        if (message.id && message.scroll) scrollTo(message.id);
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      // Capture phase: runs before next/link and form handlers, which respect defaultPrevented.
      if (target.closest('a[href], button[type="submit"], input[type="submit"]')) event.preventDefault();
      const id = target.closest<HTMLElement>('[data-block-id]')?.dataset.blockId;
      if (id) {
        setSelected(id);
        post({ source: 'pb-preview', type: 'select', id });
      }
    };
    const onSubmit = (event: Event) => event.preventDefault();

    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    post({ source: 'pb-preview', type: 'ready' });
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
    };
  }, [framed, router]);

  // After a refresh finished, scroll to a block that did not exist before it.
  useEffect(() => {
    if (!framed || refreshing || !pendingScroll.current) return;
    const element = findBlock(pendingScroll.current);
    if (element) {
      pendingScroll.current = null;
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [framed, refreshing]);

  if (framed) return <style>{BASE_CSS + (selected ? selectedCss(selected) : '')}</style>;

  return (
    <div
      role="status"
      // A floating pill (above the mobile action bar) so the page layout itself is untouched.
      className="fixed bottom-20 left-1/2 z-[70] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full bg-ink px-4 py-2 text-center text-xs font-medium text-paper shadow-lift lg:bottom-4"
    >
      <span>{label} — not the live page</span>
      {showExit ? (
        <a href={exitHref} className="underline underline-offset-2 hover:no-underline">
          Exit preview
        </a>
      ) : null}
    </div>
  );
}
