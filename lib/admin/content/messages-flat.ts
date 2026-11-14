import 'server-only';

import { MESSAGE_NAMESPACES, type MessageNamespace } from '@/lib/i18n/messages';

type Tree = { [key: string]: string | Tree };

export type MessageDefault = {
  /** "namespace.path.to.key" — the same key the `translations` table uses */
  key: string;
  namespace: MessageNamespace;
  en: string;
  /** Hindi from messages/hi/<ns>.json, or null when the key has not been translated in the files */
  hi: string | null;
};

async function loadFile(locale: 'en' | 'hi', namespace: MessageNamespace): Promise<Tree> {
  try {
    const mod = (await import(`../../../messages/${locale}/${namespace}.json`)) as { default: Tree };
    return mod.default;
  } catch {
    return {};
  }
}

function flatten(tree: Tree, prefix: string, out: Map<string, string>): void {
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}.${key}`;
    if (typeof value === 'string') out.set(path, value);
    else if (value && typeof value === 'object') flatten(value, path, out);
  }
}

/** Every UI string shipped in messages/en/*.json with its default English and Hindi text. */
export async function loadMessageDefaults(): Promise<MessageDefault[]> {
  const perNamespace = await Promise.all(
    MESSAGE_NAMESPACES.map(async (namespace) => {
      const [enTree, hiTree] = await Promise.all([loadFile('en', namespace), loadFile('hi', namespace)]);
      const en = new Map<string, string>();
      const hi = new Map<string, string>();
      flatten(enTree, namespace, en);
      flatten(hiTree, namespace, hi);
      return [...en.entries()].map(([key, value]) => ({
        key,
        namespace,
        en: value,
        hi: hi.get(key) ?? null,
      }));
    }),
  );
  return perNamespace.flat();
}

/**
 * Arguments used by an ICU message: `{name}` and `{count, plural, one {# piece} other {# pieces}}`.
 * Braces alternate between "argument" (odd depth) and "sub-message text" (even depth),
 * so the words inside plural / select branches are not mistaken for arguments.
 */
export function messageArguments(message: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    const char = message[i];
    if (char === '{') {
      depth++;
      if (depth % 2 === 1) {
        const match = /^\s*([a-zA-Z_]\w*)/.exec(message.slice(i + 1));
        if (match) names.add(match[1]!);
      }
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  return [...names];
}
