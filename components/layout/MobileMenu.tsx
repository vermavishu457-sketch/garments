'use client';

import { Menu, X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

/**
 * Mobile drawer built on the native <dialog> element: focus trapping, Escape and the
 * backdrop come from the browser, so this island is a few hundred bytes instead of a
 * dialog library. The menu markup is rendered on the server and passed as children.
 */
export function MobileMenu({
  children,
  label,
  title,
  closeLabel,
}: {
  children: ReactNode;
  label: string;
  title: string;
  closeLabel: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="grid size-11 place-items-center rounded-md transition-colors hover:bg-foreground/5 lg:hidden"
      >
        <Menu className="size-6" aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        data-lenis-prevent
        className="mobile-drawer"
        onClick={(event) => {
          // close on backdrop tap and after choosing a link
          const target = event.target as HTMLElement;
          if (target === event.currentTarget || target.closest('a')) close();
        }}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-border py-2 pl-5 pr-2">
            <p className="font-display text-xl font-medium">{title}</p>
            <button
              type="button"
              onClick={close}
              aria-label={closeLabel}
              className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </div>
      </dialog>
    </>
  );
}
