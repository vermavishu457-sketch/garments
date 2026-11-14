/**
 * Next.js instrumentation hook (project root).
 *
 * `onRequestError` is called by Next.js for every error that escapes a Server Component,
 * route handler, server action or the proxy. We:
 *   1. write one structured JSON line to the server log, and
 *   2. forward the error to Sentry when SENTRY_DSN is set (plain fetch, no SDK –
 *      see lib/monitoring/sentry.ts; docs/DEPLOYMENT.md describes the @sentry/nextjs upgrade).
 *
 * Nothing here may throw: a failure in monitoring must never change the response.
 */
import type { Instrumentation } from 'next';
import { reportError } from '@/lib/monitoring';

export function register(): void {
  // No SDK to initialise. Kept so Next.js recognises the file and for the Sentry SDK upgrade path.
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  await reportError(
    error,
    {
      path: request.path,
      method: request.method,
      route: context.routePath,
      headers: request.headers,
      tags: {
        router: context.routerKind,
        route_type: context.routeType,
        render_source: context.renderSource,
        revalidate_reason: context.revalidateReason,
        runtime: process.env.NEXT_RUNTIME,
      },
    },
    'request_error',
  );
};
