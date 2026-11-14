/**
 * Editor command history (pure, isomorphic).
 *
 * The editor keeps ONE document – `{ blocks, settings }` – and changes it only
 * through commands. Every command produces a new immutable document; the
 * reducer keeps the previous ones for undo / redo (structural sharing keeps
 * that cheap: untouched blocks are the same objects).
 *
 *  · at least 50 steps (HISTORY_LIMIT)
 *  · rapid edits of the same field are coalesced into one step (typing a
 *    sentence = one undo, not forty)
 *  · a command that changes nothing does not create a step
 */
import type { BlockInstance } from './types';
import type { PageSettings } from './validation';

export type EditorDoc = { blocks: BlockInstance[]; settings: PageSettings };

export const HISTORY_LIMIT = 50;
/** Edits of the same field closer together than this are merged into one undo step. */
export const COALESCE_WINDOW_MS = 1200;
export const MAX_ANIMATION_DELAY = 0.6;

export type BlockSettingsPatch = Partial<
  Pick<BlockInstance, 'animation' | 'animationSpeed' | 'animationDelay' | 'visibility' | 'style'>
>;

export type EditorCommand =
  | { type: 'add'; block: BlockInstance; index: number }
  | { type: 'remove'; id: string }
  | { type: 'move'; from: number; to: number }
  | { type: 'duplicate'; id: string; newId: string }
  | { type: 'props'; id: string; props: Record<string, unknown> }
  | { type: 'block'; id: string; patch: BlockSettingsPatch }
  | { type: 'settings'; patch: Partial<PageSettings> }
  /** swap the whole document (restore a version, discard the draft) – still undoable */
  | { type: 'replace'; doc: EditorDoc };

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

/** Apply one command. Returns the SAME document when the command is a no-op. */
export function applyCommand(doc: EditorDoc, command: EditorCommand): EditorDoc {
  switch (command.type) {
    case 'add': {
      if (doc.blocks.some((b) => b.id === command.block.id)) return doc;
      const index = clamp(command.index, 0, doc.blocks.length);
      const blocks = [...doc.blocks];
      blocks.splice(index, 0, command.block);
      return { ...doc, blocks };
    }
    case 'remove': {
      const blocks = doc.blocks.filter((b) => b.id !== command.id);
      return blocks.length === doc.blocks.length ? doc : { ...doc, blocks };
    }
    case 'move': {
      const { from, to } = command;
      const last = doc.blocks.length - 1;
      if (from === to || from < 0 || to < 0 || from > last || to > last) return doc;
      const blocks = [...doc.blocks];
      const [moved] = blocks.splice(from, 1);
      if (!moved) return doc;
      blocks.splice(to, 0, moved);
      return { ...doc, blocks };
    }
    case 'duplicate': {
      const index = doc.blocks.findIndex((b) => b.id === command.id);
      const source = doc.blocks[index];
      if (!source || doc.blocks.some((b) => b.id === command.newId)) return doc;
      // Anchors must stay unique on the page, so the copy starts without one.
      const copy: BlockInstance = { ...source, id: command.newId, style: { ...source.style, anchor: '' } };
      const blocks = [...doc.blocks];
      blocks.splice(index + 1, 0, copy);
      return { ...doc, blocks };
    }
    case 'props': {
      const index = doc.blocks.findIndex((b) => b.id === command.id);
      const block = doc.blocks[index];
      if (!block || block.props === command.props) return doc;
      const blocks = [...doc.blocks];
      blocks[index] = { ...block, props: command.props };
      return { ...doc, blocks };
    }
    case 'block': {
      const index = doc.blocks.findIndex((b) => b.id === command.id);
      const block = doc.blocks[index];
      if (!block) return doc;
      const next: BlockInstance = { ...block, ...command.patch };
      if (command.patch.style) next.style = { ...block.style, ...command.patch.style };
      if (command.patch.visibility) next.visibility = { ...block.visibility, ...command.patch.visibility };
      // Hard limit: long delays make a page feel broken, so they cannot be stored at all.
      next.animationDelay = clamp(next.animationDelay, 0, MAX_ANIMATION_DELAY);
      if (isDeepEqual(next, block)) return doc;
      const blocks = [...doc.blocks];
      blocks[index] = next;
      return { ...doc, blocks };
    }
    case 'settings': {
      const settings = { ...doc.settings, ...command.patch };
      if (command.patch.schemaToggles) {
        settings.schemaToggles = { ...doc.settings.schemaToggles, ...command.patch.schemaToggles };
      }
      return isDeepEqual(settings, doc.settings) ? doc : { ...doc, settings };
    }
    case 'replace':
      return command.doc === doc ? doc : command.doc;
  }
}

/* ---- undo / redo reducer ------------------------------------------------------ */

export type HistoryState = {
  past: EditorDoc[];
  present: EditorDoc;
  future: EditorDoc[];
  coalesceKey: string | null;
  coalesceAt: number;
};

export type HistoryAction =
  | {
      type: 'command';
      command: EditorCommand;
      /** same key + within COALESCE_WINDOW_MS of the previous edit → merged into that step */
      coalesce?: string;
      /** timestamp (ms) of the edit; passed in so the reducer stays pure */
      at?: number;
    }
  | { type: 'undo' }
  | { type: 'redo' }
  /** load a different document and forget the history (initial load) */
  | { type: 'reset'; doc: EditorDoc };

export function createHistory(doc: EditorDoc): HistoryState {
  return { past: [], present: doc, future: [], coalesceKey: null, coalesceAt: 0 };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'command': {
      const next = applyCommand(state.present, action.command);
      if (next === state.present) return state;
      const at = action.at ?? 0;
      const merge =
        action.coalesce !== undefined &&
        action.coalesce === state.coalesceKey &&
        state.past.length > 0 &&
        at - state.coalesceAt <= COALESCE_WINDOW_MS;
      return {
        past: merge ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: next,
        future: [],
        coalesceKey: action.coalesce ?? null,
        coalesceAt: at,
      };
    }
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, HISTORY_LIMIT),
        coalesceKey: null,
        coalesceAt: 0,
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: next,
        future: state.future.slice(1),
        coalesceKey: null,
        coalesceAt: 0,
      };
    }
    case 'reset':
      return createHistory(action.doc);
  }
}

export const canUndo = (state: HistoryState): boolean => state.past.length > 0;
export const canRedo = (state: HistoryState): boolean => state.future.length > 0;

/* ---- comparing versions ------------------------------------------------------- */

/** Structural equality for JSON-like values (key order does not matter). */
export function isDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => isDeepEqual(item, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    // `undefined` and "missing" are the same thing once the value went through JSON.
    if (!isDeepEqual(left[key], right[key])) return false;
  }
  return true;
}

export type BlockDiff = {
  id: string;
  type: string;
  change: 'added' | 'removed' | 'changed';
  /** changed prop names, plus 'animation' | 'visibility' | 'style' | 'position' */
  changes: string[];
};

/** Ids that keep their relative order in both lists (longest common subsequence). */
function longestCommonOrder(a: string[], b: string[]): Set<string> {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] =
        a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(a[i]!);
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  return kept;
}

/** Simple per-block diff between two versions of a page (matched by block id). */
export function diffBlocks(before: BlockInstance[], after: BlockInstance[]): BlockDiff[] {
  const previous = new Map(before.map((b) => [b.id, b]));
  const current = new Set(after.map((b) => b.id));
  // Position is compared among the blocks both versions share, and only blocks
  // outside the longest common order count as moved – so dragging one section
  // does not flag every section it jumped over.
  const settled = longestCommonOrder(
    before.filter((b) => current.has(b.id)).map((b) => b.id),
    after.filter((b) => previous.has(b.id)).map((b) => b.id),
  );

  const diffs: BlockDiff[] = [];
  for (const block of after) {
    const old = previous.get(block.id);
    if (!old) {
      diffs.push({ id: block.id, type: block.type, change: 'added', changes: [] });
      continue;
    }
    const changes: string[] = [];
    if (old.type !== block.type) changes.push('type');
    for (const key of new Set([...Object.keys(old.props), ...Object.keys(block.props)])) {
      if (!isDeepEqual(old.props[key], block.props[key])) changes.push(key);
    }
    if (
      old.animation !== block.animation ||
      old.animationSpeed !== block.animationSpeed ||
      old.animationDelay !== block.animationDelay
    ) {
      changes.push('animation');
    }
    if (!isDeepEqual(old.visibility, block.visibility)) changes.push('visibility');
    if (!isDeepEqual(old.style, block.style)) changes.push('style');
    if (!settled.has(block.id)) changes.push('position');
    if (changes.length) diffs.push({ id: block.id, type: block.type, change: 'changed', changes });
  }
  for (const block of before) {
    if (!current.has(block.id)) {
      diffs.push({ id: block.id, type: block.type, change: 'removed', changes: [] });
    }
  }
  return diffs;
}

/* ---- DTO ------------------------------------------------------------------------ */

export type VersionSummary = {
  id: string;
  versionNumber: number;
  label: string | null;
  /** created by a Publish (as opposed to "Save version" / automatic snapshots) */
  isPublished: boolean;
  /** the version the public site is serving right now */
  isLive: boolean;
  author: string | null;
  createdAt: string;
};
