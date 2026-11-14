import 'server-only';

import type { z } from 'zod';
import { AuthError, assertPermission, assertUser, type SessionUser } from '@/lib/auth/session';
import type { Permission } from '@/lib/auth/permissions';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { fail, type ActionResult } from '@/lib/utils';

/**
 * Standard wrappers for Server Actions. They give every action the same
 * behaviour: server-side authorisation, no thrown errors reaching the client,
 * and a typed `ActionResult` the UI can render.
 *
 *   export async function saveProduct(formData: FormData) {
 *     return staffAction('products', async (user) => { … return ok(undefined, 'Saved'); });
 *   }
 */
const DEMO_MESSAGE = 'Demo mode: connect Supabase (see README) to enable this.';

function handleError<T>(error: unknown): ActionResult<T> {
  if (error instanceof AuthError) return fail(error.message);
  // Next.js control-flow errors (redirect / notFound) must propagate.
  if (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest: unknown }).digest === 'string'
  ) {
    const digest = (error as { digest: string }).digest;
    if (
      digest.startsWith('NEXT_REDIRECT') ||
      digest.startsWith('NEXT_HTTP_ERROR_FALLBACK') ||
      digest === 'NEXT_NOT_FOUND'
    )
      throw error;
  }
  console.error('[action] unexpected error', error);
  return fail('Something went wrong. Please try again.');
}

/** Admin / staff action. Role and permission are checked on the server from profiles.role. */
export async function staffAction<T>(
  permission: Permission,
  handler: (user: SessionUser) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  if (!isSupabaseConfigured || !isAdminClientConfigured()) return fail(DEMO_MESSAGE);
  try {
    return await handler(await assertPermission(permission));
  } catch (error) {
    return handleError<T>(error);
  }
}

/** Signed-in customer action. */
export async function userAction<T>(
  handler: (user: SessionUser) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  if (!isSupabaseConfigured) return fail(DEMO_MESSAGE);
  try {
    return await handler(await assertUser());
  } catch (error) {
    return handleError<T>(error);
  }
}

/** Public action (guest allowed). Callers must add rateLimit() + checkBot() + Zod validation. */
export async function publicAction<T>(handler: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  if (!isSupabaseConfigured || !isAdminClientConfigured()) return fail(DEMO_MESSAGE);
  try {
    return await handler();
  } catch (error) {
    return handleError<T>(error);
  }
}

/**
 * FormData → plain object. Repeated keys become arrays; keys ending in `[]` are
 * always arrays; keys ending in `:json` are JSON-parsed; checkboxes ("on") → true.
 */
export function formDataToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, value] of formData.entries()) {
    if (rawKey.startsWith('$ACTION')) continue;
    if (value instanceof File) continue;
    let key = rawKey;
    let parsed: unknown = value;
    if (key.endsWith(':json')) {
      key = key.slice(0, -5);
      try {
        parsed = JSON.parse(value);
      } catch {
        parsed = undefined;
      }
    } else if (value === 'on') {
      parsed = true;
    }
    const isArray = key.endsWith('[]');
    if (isArray) key = key.slice(0, -2);
    if (isArray) {
      out[key] = [...((out[key] as unknown[] | undefined) ?? []), parsed];
    } else if (key in out) {
      const existing = out[key];
      out[key] = Array.isArray(existing) ? [...existing, parsed] : [existing, parsed];
    } else {
      out[key] = parsed;
    }
  }
  return out;
}

/** Validate FormData (or any input) with a Zod schema → data or a ready-to-return failure with field errors. */
export function parseInput<S extends z.ZodTypeAny>(
  schema: S,
  input: FormData | unknown,
): { ok: true; data: z.infer<S> } | { ok: false; error: ActionResult<never> } {
  const raw = input instanceof FormData ? formDataToObject(input) : input;
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[]>;
  return { ok: false, error: fail('Please check the highlighted fields.', fieldErrors) };
}
