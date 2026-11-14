import 'server-only';

import { z } from 'zod';
import { serverEnv } from '@/lib/env';
import { fail, ok, type ActionResult } from '@/lib/utils';

/**
 * "Translate with AI, then review" (page builder + product editor).
 * Returns a DRAFT Hindi translation for the given English fields. Nothing is
 * published automatically: the admin reviews and edits the draft first
 * (pages stay `translation_reviewed = false` / "translation pending" until then).
 *
 * Calls the Anthropic Messages API over plain HTTPS (no SDK is installed):
 *   POST https://api.anthropic.com/v1/messages
 *   headers  x-api-key, anthropic-version, content-type
 *   body     model, max_tokens, system, messages, output_config { effort, format }
 * Structured outputs (`output_config.format`) guarantee the reply is JSON in our
 * shape; it is still validated with Zod before use.
 *
 * Model: env AI_TRANSLATE_MODEL, default `claude-sonnet-5-5`. Use a current
 * model id (the request sends `output_config.effort` and a JSON schema, which
 * older model generations reject).
 */
const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_TOKENS = 16_000;

/** Chunk limits keep each request comfortably inside the 60 s timeout. */
const MAX_CHUNK_CHARS = 3_500;
const MAX_CHUNK_ITEMS = 40;
const MAX_PARALLEL_REQUESTS = 3;

/**
 * Models whose safety classifiers can decline a request (`stop_reason: "refusal"`).
 * For these we opt in to server-side fallback so a false positive on ordinary
 * product copy is retried on another model inside the same API call.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MODELS_WITH_FALLBACK = new Set([
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-fable-5-2',
  'claude-fable-5-1',
]);

const SYSTEM_PROMPT = `You translate website copy from English to Hindi for an Indian garments manufacturer. The readers are Indian garment buyers: shop owners, wholesalers, brands, schools, companies and retail customers. Many read Hindi on a phone and are not fluent in English.

How to translate:
- Write natural, simple, everyday Hindi in Devanagari script — the way a helpful salesperson would explain it, not formal or literary Hindi. Prefer short sentences.
- Keep these exactly as they are, in Latin script: placeholders in curly braces such as {brand}, {city}, {state}, {phone}, {email}, {year}; numbers, prices, the ₹ sign, units and measurements (GSM, kg, cm, inch, pcs, %); sizes (S, M, L, XL, XXL); codes, e-mail addresses, phone numbers and URLs.
- Keep common commerce and garment words that Indian buyers use in English, in Latin script: GST, GSTIN, MOQ, UPI, OTP, COD, NEFT, RTGS, IMPS, WhatsApp, Razorpay, HSN, AWB, PDF, B2B, T-shirt, Polo T-shirt, Hoodie, Sweatshirt, Track Pant, Track Suit, Jacket, Lower, Capri. Brand and company names are never translated or transliterated.
- HTML: keep every tag and attribute exactly as given and in the same order; translate only the text between tags. A text may be a fragment of a longer document and start or end in the middle of a list or table — keep its tags as they are and do not add or close anything.
- Keep line breaks and separator characters such as | exactly where they are.
- Translate the meaning faithfully. Do not add claims, promises, numbers, prices or details that are not in the English text, and do not leave anything out.
- If a text is already in Hindi, or is only a name, a code or a number, return it unchanged.

You receive a JSON object {"items":[{"id":"...","text":"..."}]}. Return one item for every id you received, with the same id and the Hindi translation as "text".`;

/** JSON schema for structured outputs (fixed shape, so the API compiles it once and caches it). */
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, text: { type: 'string' } },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

const translationSchema = z.object({
  items: z.array(z.object({ id: z.string(), text: z.string() })),
});

const apiResponseSchema = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()),
  stop_reason: z.string().nullish(),
});

const apiErrorSchema = z.object({
  error: z.object({ type: z.string().optional(), message: z.string().optional() }),
});

type Part = { id: string; text: string };

export function isAiTranslateConfigured(): boolean {
  return Boolean(serverEnv().ANTHROPIC_API_KEY);
}

/* ---- chunking ----------------------------------------------------------------- */

/**
 * Split one long text (a policy page can be 20 000 characters) into pieces of at
 * most ~`max` characters at paragraph boundaries. Joining the pieces gives back
 * the original text exactly, so the translated pieces can simply be concatenated.
 */
export function splitLongText(text: string, max = MAX_CHUNK_CHARS): string[] {
  if (text.length <= max) return [text];
  // After a closing block tag, or after a blank line / sentence end in plain text.
  const boundaries = /(?<=<\/(?:p|h[1-6]|ul|ol|blockquote|table|li|tr)>)|(?<=\n\s*\n)|(?<=[.!?।]\s)/gi;
  const pieces = text.split(boundaries).filter((piece) => piece !== '');
  const out: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current !== '' && current.length + piece.length > max) {
      out.push(current);
      current = '';
    }
    current += piece;
  }
  if (current !== '') out.push(current);
  return out;
}

/** Group parts into requests bounded by characters and item count. */
export function chunkParts<T extends { text: string }>(
  parts: T[],
  maxChars = MAX_CHUNK_CHARS,
  maxItems = MAX_CHUNK_ITEMS,
): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const part of parts) {
    if (current.length > 0 && (size + part.text.length > maxChars || current.length >= maxItems)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(part);
    size += part.text.length;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/* ---- one API request ---------------------------------------------------------- */

class TranslateError extends Error {}

function parseJsonLoose(text: string): unknown {
  // Structured outputs return bare JSON; the fence stripping only matters if the
  // configured model ignored the format and wrapped its answer in ```json.
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callApi(body: string, headers: Record<string, string>): Promise<Response> {
  try {
    return await fetch(API_URL, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new TranslateError(
      timedOut
        ? 'The AI translation timed out. Please try again.'
        : 'Could not reach the AI translation service. Check the server’s internet connection and try again.',
    );
  }
}

async function describeFailure(response: Response): Promise<string> {
  let detail = '';
  try {
    const parsed = apiErrorSchema.safeParse(await response.json());
    if (parsed.success) detail = parsed.data.error.message ?? '';
  } catch {
    // non-JSON error body
  }
  if (response.status === 401 || response.status === 403)
    return 'The AI translation key was rejected. Check ANTHROPIC_API_KEY.';
  if (response.status === 404)
    return 'The AI translation model was not found. Check AI_TRANSLATE_MODEL (default: claude-sonnet-5-5).';
  if (response.status === 429)
    return 'The AI translation service is busy (rate limit). Try again in a minute.';
  if (response.status >= 500)
    return 'The AI translation service is temporarily unavailable. Try again shortly.';
  return `The AI translation request was rejected${detail ? `: ${detail}` : '.'}`;
}

async function translateChunk(parts: Part[], context: string | undefined): Promise<Map<string, string>> {
  const env = serverEnv();
  const model = env.AI_TRANSLATE_MODEL ?? DEFAULT_MODEL;
  const useFallback = MODELS_WITH_FALLBACK.has(model);

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': env.ANTHROPIC_API_KEY ?? '',
    'anthropic-version': API_VERSION,
    ...(useFallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
  };
  const body = JSON.stringify({
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    // Translation is routine generation: low effort keeps it quick and inside the timeout.
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
    ...(useFallback ? { fallbacks: 'default' } : {}),
    messages: [
      {
        role: 'user',
        content: `${context ? `Where this text appears: ${context}\n\n` : ''}Translate the "text" of every item to Hindi.\n\n${JSON.stringify(
          { items: parts },
        )}`,
      },
    ],
  });

  let response = await callApi(body, headers);
  if (response.status === 429 || response.status >= 500) {
    // One retry for transient overload / rate limiting.
    const retryAfter = Number(response.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 8) * 1000 : 1500;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    response = await callApi(body, headers);
  }
  if (!response.ok) throw new TranslateError(await describeFailure(response));

  const message = apiResponseSchema.safeParse(await response.json().catch(() => null));
  if (!message.success) throw new TranslateError('The AI translation service sent an unexpected reply.');
  // Always look at stop_reason before reading content.
  if (message.data.stop_reason === 'refusal')
    throw new TranslateError('The AI model declined to translate part of this text. Translate it manually.');
  if (message.data.stop_reason === 'max_tokens')
    throw new TranslateError(
      'The translation was cut off because the text is too long. Shorten it and retry.',
    );

  const text = message.data.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
  let parsed: z.infer<typeof translationSchema>;
  try {
    parsed = translationSchema.parse(parseJsonLoose(text));
  } catch {
    throw new TranslateError('The AI translation came back in an unexpected format. Please try again.');
  }
  const result = new Map(parsed.items.map((item) => [item.id, item.text]));
  for (const part of parts) {
    if (!result.has(part.id))
      throw new TranslateError('The AI translation was incomplete. Please try again.');
  }
  return result;
}

/* ---- public API ---------------------------------------------------------------- */

const TOKEN = /\{[a-z_]+\}/gi;

/** A translation that lost a {token} would print wrong text on the site: keep the English for that field. */
function keepsTokens(source: string, translated: string): boolean {
  return (source.match(TOKEN) ?? []).every((token) => translated.includes(token));
}

export async function translateToHindi(
  fields: Record<string, string>,
  context?: string,
): Promise<ActionResult<Record<string, string>>> {
  if (!isAiTranslateConfigured())
    return fail('AI translation is not configured. Add ANTHROPIC_API_KEY to enable it.');

  const output: Record<string, string> = {};
  // Short ids keep the payload small and stop the model from "translating" our keys.
  const parts: Part[] = [];
  /** per field: its pieces in order – either fixed text (whitespace) or the id of a part to translate */
  const pieceIds = new Map<string, Array<{ id?: string; fixed?: string }>>();
  let counter = 0;
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== 'string' || value.trim() === '') {
      output[key] = value ?? '';
      continue;
    }
    const pieces: Array<{ id?: string; fixed?: string }> = [];
    for (const piece of splitLongText(value)) {
      // Whitespace around a piece is restored by us, so joining pieces never glues words together.
      const lead = /^\s*/.exec(piece)?.[0] ?? '';
      const core = piece.slice(lead.length).trimEnd();
      const trail = piece.slice(lead.length + core.length);
      if (lead) pieces.push({ fixed: lead });
      if (core) {
        const id = `t${++counter}`;
        pieces.push({ id });
        parts.push({ id, text: core });
      }
      if (trail) pieces.push({ fixed: trail });
    }
    pieceIds.set(key, pieces);
  }
  if (parts.length === 0) return ok(output);

  const translated = new Map<string, string>();
  const chunks = chunkParts(parts);
  try {
    for (let i = 0; i < chunks.length; i += MAX_PARALLEL_REQUESTS) {
      const batch = chunks.slice(i, i + MAX_PARALLEL_REQUESTS);
      const results = await Promise.all(batch.map((chunk) => translateChunk(chunk, context)));
      for (const result of results) for (const [id, text] of result) translated.set(id, text);
    }
  } catch (error) {
    if (error instanceof TranslateError) return fail(error.message);
    console.error('[ai-translate] unexpected error', error);
    return fail('AI translation failed. Please try again.');
  }

  for (const [key, pieces] of pieceIds) {
    const source = fields[key] ?? '';
    const hindi = pieces
      .map((piece) => (piece.id ? (translated.get(piece.id) ?? '').trim() : (piece.fixed ?? '')))
      .join('');
    output[key] = hindi.trim() !== '' && keepsTokens(source, hindi) ? hindi : source;
  }
  return ok(output, 'Hindi draft created. Review it before publishing.');
}
