/**
 * Minimal Sentry forwarder – no SDK.
 *
 * `@sentry/nextjs` adds a build plugin, client bundle weight and config files. Until the
 * client decides they want it (docs/DEPLOYMENT.md → "Error monitoring" describes the upgrade),
 * server errors are forwarded with one `fetch` to Sentry's envelope endpoint. That is enough
 * to get alerting, grouping and stack traces for server-side failures.
 *
 * Rules:
 *   · never throws and never blocks a request for more than SEND_TIMEOUT_MS
 *   · sends no cookies, no Authorization header and no query strings (they can carry
 *     signed order / quote / preview tokens)
 *   · runtime-agnostic (Node and Edge): only `fetch`, `URL` and `crypto.randomUUID`
 */

export type SentryDsn = {
  publicKey: string;
  projectId: string;
  /** https://o123.ingest.sentry.io/api/456/envelope/ */
  envelopeUrl: string;
  /** the DSN without any secret key part, echoed in the envelope header */
  dsn: string;
};

export type ErrorContext = {
  /** request path; the query string is removed before logging or sending */
  path?: string;
  method?: string;
  /** e.g. '/[locale]/products/[category]/[slug]' or a job name such as 'cron:reconcile-payments' */
  route?: string;
  /** small, non-personal labels shown as Sentry tags */
  tags?: Record<string, string | number | boolean | null | undefined>;
  /** extra structured data (ids, counts). Do not put personal data here. */
  extra?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  level?: 'fatal' | 'error' | 'warning';
};

type SentryFrame = {
  function?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

export type SentryEvent = {
  event_id: string;
  timestamp: number;
  platform: 'node';
  level: 'fatal' | 'error' | 'warning';
  logger: string;
  environment: string;
  release?: string;
  server_name?: string;
  transaction?: string;
  exception: {
    values: Array<{
      type: string;
      value: string;
      stacktrace?: { frames: SentryFrame[] };
      mechanism: { type: string; handled: boolean };
    }>;
  };
  request?: { url?: string; method?: string; headers?: Record<string, string> };
  tags: Record<string, string>;
  extra: Record<string, unknown>;
};

const SEND_TIMEOUT_MS = 2000;
const MAX_MESSAGE = 2000;
const MAX_FRAMES = 50;
/** Only these request headers ever leave the server. */
const SAFE_HEADERS = ['user-agent', 'x-vercel-id', 'x-vercel-deployment-url', 'accept-language'];

/** Parse `https://<publicKey>@<host>[/<prefix>]/<projectId>`. Returns null for anything malformed. */
export function parseDsn(dsn: string | null | undefined): SentryDsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const publicKey = decodeURIComponent(url.username);
    const segments = url.pathname.split('/').filter(Boolean);
    const projectId = segments.pop();
    if (!publicKey || !projectId || !/^[A-Za-z0-9_-]+$/.test(projectId)) return null;
    const prefix = segments.length ? `/${segments.join('/')}` : '';
    const origin = `${url.protocol}//${url.host}`;
    return {
      publicKey,
      projectId,
      envelopeUrl: `${origin}${prefix}/api/${projectId}/envelope/`,
      // legacy DSNs carry `key:secret@` – the secret part is never forwarded
      dsn: `${url.protocol}//${publicKey}@${url.host}${prefix}/${projectId}`,
    };
  } catch {
    return null;
  }
}

export function stripQuery(path: string | undefined): string | undefined {
  if (!path) return path;
  const cut = path.search(/[?#]/);
  return cut === -1 ? path : path.slice(0, cut);
}

function eventId(): string {
  try {
    return crypto.randomUUID().replace(/-/g, '');
  } catch {
    let id = '';
    for (let i = 0; i < 32; i++) id += Math.floor(Math.random() * 16).toString(16);
    return id;
  }
}

/** V8 stack → Sentry frames (oldest call first, as Sentry expects). */
export function parseStack(stack: string | undefined): SentryFrame[] {
  if (!stack) return [];
  const frames: SentryFrame[] = [];
  for (const line of stack.split('\n')) {
    const match = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (!match) continue;
    const filename = match[2]!;
    frames.push({
      function: match[1] || '<anonymous>',
      filename,
      lineno: Number(match[3]),
      colno: Number(match[4]),
      in_app: !/node_modules|node:internal|next\/dist/.test(filename),
    });
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames.reverse();
}

function describe(error: unknown): { type: string; value: string; stack?: string; digest?: string } {
  if (error instanceof Error) {
    const digest = (error as Error & { digest?: unknown }).digest;
    return {
      type: error.name || 'Error',
      value: (error.message || 'Unknown error').slice(0, MAX_MESSAGE),
      stack: error.stack,
      digest: typeof digest === 'string' ? digest : undefined,
    };
  }
  let value: string;
  try {
    value = typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    value = String(error);
  }
  return { type: 'NonError', value: (value ?? 'undefined').slice(0, MAX_MESSAGE) };
}

function safeHeaders(headers: ErrorContext['headers']): Record<string, string> | undefined {
  if (!headers) return undefined;
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!SAFE_HEADERS.includes(name.toLowerCase()) || value === undefined) continue;
    out[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return Object.keys(out).length ? out : undefined;
}

export function buildEvent(error: unknown, context: ErrorContext = {}): SentryEvent {
  const info = describe(error);
  const frames = parseStack(info.stack);
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(context.tags ?? {})) {
    if (value !== null && value !== undefined) tags[key] = String(value).slice(0, 200);
  }
  const path = stripQuery(context.path);
  return {
    event_id: eventId(),
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: context.level ?? 'error',
    logger: 'garments-site',
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    release: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
    server_name: process.env.VERCEL_REGION || undefined,
    transaction: context.route ?? path,
    exception: {
      values: [
        {
          type: info.type,
          value: info.value,
          ...(frames.length ? { stacktrace: { frames } } : {}),
          mechanism: { type: 'instrumentation', handled: false },
        },
      ],
    },
    ...(path || context.method
      ? { request: { url: path, method: context.method, headers: safeHeaders(context.headers) } }
      : {}),
    tags,
    extra: { ...(context.extra ?? {}), ...(info.digest ? { digest: info.digest } : {}) },
  };
}

/** Sentry envelope: header line, item header line, item payload (newline-delimited JSON). */
export function buildEnvelope(dsn: SentryDsn, event: SentryEvent): string {
  const header = { event_id: event.event_id, sent_at: new Date().toISOString(), dsn: dsn.dsn };
  const item = { type: 'event', content_type: 'application/json' };
  return `${JSON.stringify(header)}\n${JSON.stringify(item)}\n${JSON.stringify(event)}\n`;
}

let cachedDsn: { raw: string | undefined; parsed: SentryDsn | null } | null = null;

function configuredDsn(): SentryDsn | null {
  const raw = process.env.SENTRY_DSN;
  if (!cachedDsn || cachedDsn.raw !== raw) cachedDsn = { raw, parsed: parseDsn(raw) };
  return cachedDsn.parsed;
}

export function isSentryConfigured(): boolean {
  return configuredDsn() !== null;
}

/**
 * Forward an error to Sentry when SENTRY_DSN is set. Resolves to true when Sentry accepted
 * the event, false otherwise (not configured, network error, timeout, non-2xx). Never throws.
 */
export async function captureException(
  error: unknown,
  context: ErrorContext = {},
  options: { dsn?: string; fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  try {
    const dsn = options.dsn !== undefined ? parseDsn(options.dsn) : configuredDsn();
    if (!dsn) return false;
    const event = buildEvent(error, context);
    const response = await (options.fetchImpl ?? fetch)(dsn.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=garments-site/1.0, sentry_key=${dsn.publicKey}`,
      },
      body: buildEnvelope(dsn, event),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      cache: 'no-store',
    });
    return response.ok;
  } catch {
    // Monitoring must never make a failing request fail harder.
    return false;
  }
}
