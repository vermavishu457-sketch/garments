/**
 * toast.success('Saved') / toast.error('…') / toast.info('…') / toast('…', options)
 *
 * A thin proxy around `sonner`: the library is imported on first use (and by
 * LazyToaster after the page is idle) instead of sitting in every page's initial
 * JavaScript. Toasts are only ever fired from user actions, so the short async hop
 * is invisible. Announced politely to screen readers by sonner.
 */
import type { ExternalToast } from 'sonner';

type Kind = 'message' | 'success' | 'error' | 'info' | 'warning';

function show(kind: Kind, message: string, options?: ExternalToast): void {
  void import('sonner')
    .then(({ toast: sonner }) => {
      if (kind === 'message') sonner(message, options);
      else sonner[kind](message, options);
    })
    .catch(() => {
      // the toast is feedback only – never break the action that triggered it
    });
}

type Toast = ((message: string, options?: ExternalToast) => void) &
  Record<Exclude<Kind, 'message'>, (message: string, options?: ExternalToast) => void>;

export const toast: Toast = Object.assign(
  (message: string, options?: ExternalToast) => show('message', message, options),
  {
    success: (message: string, options?: ExternalToast) => show('success', message, options),
    error: (message: string, options?: ExternalToast) => show('error', message, options),
    info: (message: string, options?: ExternalToast) => show('info', message, options),
    warning: (message: string, options?: ExternalToast) => show('warning', message, options),
  },
);
