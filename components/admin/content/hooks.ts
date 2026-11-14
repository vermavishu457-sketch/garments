'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from '@/components/ui/toaster';
import type { ActionResult } from '@/lib/utils';

/**
 * Local copy of server data that can be changed optimistically (drag to reorder,
 * toggles) and snaps back to the server's version whenever the route refreshes.
 * Uses React's "adjust state while rendering" pattern, so there is no effect and no flicker.
 */
export function useSyncedState<T>(source: T): [T, (value: T) => void] {
  const [previous, setPrevious] = useState(source);
  const [value, setValue] = useState(source);
  if (previous !== source) {
    setPrevious(source);
    setValue(source);
  }
  return [value, setValue];
}

/** Run a server action from an event handler: toast the result, refresh server data. */
export function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run<T>(
    action: () => Promise<ActionResult<T>>,
    options: { onSuccess?: (data: T) => void; onError?: () => void; quiet?: boolean } = {},
  ) {
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await action();
      } catch {
        result = { ok: false, error: 'Something went wrong. Please try again.' };
      }
      if (result.ok) {
        if (result.message && !options.quiet) toast.success(result.message);
        options.onSuccess?.(result.data);
        router.refresh();
      } else {
        toast.error(result.error);
        options.onError?.();
        router.refresh(); // drop any optimistic change
      }
    });
  }

  return { run, pending };
}
