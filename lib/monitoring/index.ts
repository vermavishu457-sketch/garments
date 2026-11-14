/**
 * Error reporting entry point for server code.
 *
 *   import { reportError } from '@/lib/monitoring';
 *   await reportError(error, { route: 'cron:reconcile-payments', extra: { orderId } });
 *
 * Always writes ONE structured JSON line to stderr (searchable in Vercel → Logs and any log
 * drain) and, when SENTRY_DSN is set, forwards the error to Sentry. Never throws.
 *
 * Unhandled errors in pages, layouts, route handlers and server actions arrive here
 * automatically through `onRequestError` in /instrumentation.ts – call this directly only
 * for errors you catch and swallow yourself (webhooks, cron jobs, notification fan-out).
 */
import { captureException, stripQuery, type ErrorContext } from './sentry';

export { captureException, isSentryConfigured, parseDsn, type ErrorContext } from './sentry';

/** Next.js throws these to steer rendering (redirect(), notFound(), static bail-out). They are not failures. */
const CONTROL_FLOW =
  /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/;

export function isControlFlowError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  const message = (error as { message?: unknown }).message;
  return (
    (typeof digest === 'string' && CONTROL_FLOW.test(digest)) ||
    (typeof message === 'string' && CONTROL_FLOW.test(message))
  );
}

export type ErrorLogLine = {
  level: 'error';
  event: string;
  time: string;
  name: string;
  message: string;
  digest?: string;
  path?: string;
  method?: string;
  route?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  stack?: string;
};

/** The log line, built separately so it can be asserted on without capturing stderr. */
export function buildLogLine(
  error: unknown,
  context: ErrorContext = {},
  event = 'server_error',
): ErrorLogLine {
  const isError = error instanceof Error;
  const digest = isError ? (error as Error & { digest?: unknown }).digest : undefined;
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(context.tags ?? {})) {
    if (value !== null && value !== undefined) tags[key] = String(value);
  }
  let message: string;
  try {
    message = isError ? error.message : typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    message = String(error);
  }
  return {
    level: 'error',
    event,
    time: new Date().toISOString(),
    name: isError ? error.name : 'NonError',
    message: (message ?? 'undefined').slice(0, 2000),
    ...(typeof digest === 'string' ? { digest } : {}),
    ...(context.path ? { path: stripQuery(context.path) } : {}),
    ...(context.method ? { method: context.method } : {}),
    ...(context.route ? { route: context.route } : {}),
    ...(Object.keys(tags).length ? { tags } : {}),
    ...(context.extra && Object.keys(context.extra).length ? { extra: context.extra } : {}),
    // keep the line bounded: the top of the stack is what identifies the failure
    ...(isError && error.stack ? { stack: error.stack.split('\n').slice(0, 12).join('\n') } : {}),
  };
}

export async function reportError(
  error: unknown,
  context: ErrorContext = {},
  event = 'server_error',
): Promise<void> {
  try {
    if (isControlFlowError(error)) return;
    let line: string;
    try {
      line = JSON.stringify(buildLogLine(error, context, event));
    } catch {
      // `extra` held something JSON cannot represent (cycle, BigInt): log without it
      line = JSON.stringify(buildLogLine(error, { ...context, extra: undefined }, event));
    }
    console.error(line);
    await captureException(error, context);
  } catch {
    // never let monitoring become the failure
  }
}
