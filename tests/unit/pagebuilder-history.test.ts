import { describe, expect, it } from 'vitest';
import {
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
  applyCommand,
  canRedo,
  canUndo,
  createHistory,
  diffBlocks,
  historyReducer,
  isDeepEqual,
  type EditorCommand,
  type EditorDoc,
  type HistoryState,
} from '@/lib/pagebuilder/history';
import { blockInstanceSchema, type BlockInstance } from '@/lib/pagebuilder/types';
import { draftSettingsSchema } from '@/lib/pagebuilder/validation';

const block = (id: string, props: Record<string, unknown> = {}): BlockInstance =>
  blockInstanceSchema.parse({ id, type: 'heading', props });

const doc = (...ids: string[]): EditorDoc => ({
  blocks: ids.map((id) => block(id, { title: id })),
  settings: draftSettingsSchema.parse({ title: 'Page', slug: 'page' }),
});

const run = (state: HistoryState, command: EditorCommand, coalesce?: string, at = 0) =>
  historyReducer(state, { type: 'command', command, coalesce, at });

const ids = (state: HistoryState) => state.present.blocks.map((b) => b.id);

describe('applyCommand', () => {
  it('adds, removes, moves and duplicates blocks without mutating the input', () => {
    const start = doc('a', 'b', 'c');
    const added = applyCommand(start, { type: 'add', block: block('x'), index: 1 });
    expect(added.blocks.map((b) => b.id)).toEqual(['a', 'x', 'b', 'c']);
    expect(start.blocks.map((b) => b.id)).toEqual(['a', 'b', 'c']);

    const moved = applyCommand(start, { type: 'move', from: 0, to: 2 });
    expect(moved.blocks.map((b) => b.id)).toEqual(['b', 'c', 'a']);

    const removed = applyCommand(start, { type: 'remove', id: 'b' });
    expect(removed.blocks.map((b) => b.id)).toEqual(['a', 'c']);

    const withAnchor = applyCommand(start, {
      type: 'block',
      id: 'a',
      patch: { style: { ...start.blocks[0]!.style, anchor: 'top' } },
    });
    const duplicated = applyCommand(withAnchor, { type: 'duplicate', id: 'a', newId: 'a2' });
    expect(duplicated.blocks.map((b) => b.id)).toEqual(['a', 'a2', 'b', 'c']);
    expect(duplicated.blocks[1]!.props).toEqual({ title: 'a' });
    // anchors must stay unique on a page
    expect(duplicated.blocks[1]!.style.anchor).toBe('');
  });

  it('returns the same document for no-ops', () => {
    const start = doc('a', 'b');
    expect(applyCommand(start, { type: 'remove', id: 'missing' })).toBe(start);
    expect(applyCommand(start, { type: 'move', from: 1, to: 1 })).toBe(start);
    expect(applyCommand(start, { type: 'move', from: 0, to: 9 })).toBe(start);
    expect(applyCommand(start, { type: 'add', block: block('a'), index: 0 })).toBe(start);
    expect(applyCommand(start, { type: 'props', id: 'a', props: start.blocks[0]!.props })).toBe(start);
    expect(applyCommand(start, { type: 'block', id: 'a', patch: { animation: 'none' } })).toBe(start);
    expect(applyCommand(start, { type: 'settings', patch: { title: 'Page' } })).toBe(start);
  });

  it('enforces the animation delay limit (0–0.6 s)', () => {
    const start = doc('a');
    const slow = applyCommand(start, { type: 'block', id: 'a', patch: { animationDelay: 5 } });
    expect(slow.blocks[0]!.animationDelay).toBe(0.6);
    const negative = applyCommand(slow, { type: 'block', id: 'a', patch: { animationDelay: -1 } });
    expect(negative.blocks[0]!.animationDelay).toBe(0);
  });

  it('merges style, visibility and page settings patches', () => {
    const start = doc('a');
    const hidden = applyCommand(start, {
      type: 'block',
      id: 'a',
      patch: { visibility: { desktop: true, mobile: false } },
    });
    expect(hidden.blocks[0]!.visibility).toEqual({ desktop: true, mobile: false });
    const settings = applyCommand(start, { type: 'settings', patch: { noindex: true, seoTitle: 'SEO' } });
    expect(settings.settings).toMatchObject({ title: 'Page', noindex: true, seoTitle: 'SEO' });
    expect(settings.blocks).toBe(start.blocks);
  });
});

describe('historyReducer', () => {
  it('undoes and redoes every kind of change', () => {
    let state = createHistory(doc('a', 'b'));
    expect(canUndo(state)).toBe(false);
    state = run(state, { type: 'add', block: block('c'), index: 2 });
    state = run(state, { type: 'move', from: 2, to: 0 });
    state = run(state, { type: 'props', id: 'a', props: { title: 'Changed' } });
    state = run(state, { type: 'settings', patch: { title: 'New title' } });
    expect(ids(state)).toEqual(['c', 'a', 'b']);
    expect(state.past).toHaveLength(4);

    state = historyReducer(state, { type: 'undo' });
    expect(state.present.settings.title).toBe('Page');
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.blocks[1]!.props).toEqual({ title: 'a' });
    state = historyReducer(state, { type: 'undo' });
    expect(ids(state)).toEqual(['a', 'b', 'c']);
    state = historyReducer(state, { type: 'undo' });
    expect(ids(state)).toEqual(['a', 'b']);
    expect(canUndo(state)).toBe(false);
    expect(historyReducer(state, { type: 'undo' })).toBe(state);

    expect(canRedo(state)).toBe(true);
    for (let i = 0; i < 4; i++) state = historyReducer(state, { type: 'redo' });
    expect(ids(state)).toEqual(['c', 'a', 'b']);
    expect(state.present.settings.title).toBe('New title');
    expect(canRedo(state)).toBe(false);
    expect(historyReducer(state, { type: 'redo' })).toBe(state);
  });

  it('drops the redo stack when a new change is made after undo', () => {
    let state = createHistory(doc('a'));
    state = run(state, { type: 'add', block: block('b'), index: 1 });
    state = historyReducer(state, { type: 'undo' });
    state = run(state, { type: 'add', block: block('c'), index: 1 });
    expect(canRedo(state)).toBe(false);
    expect(ids(state)).toEqual(['a', 'c']);
  });

  it('does not create a step for a command that changes nothing', () => {
    const state = createHistory(doc('a'));
    expect(run(state, { type: 'remove', id: 'nope' })).toBe(state);
  });

  it('coalesces rapid typing in one field into a single undo step', () => {
    let state = createHistory(doc('a'));
    const type = (text: string, at: number, key = 'a:title') =>
      (state = run(state, { type: 'props', id: 'a', props: { title: text } }, key, at));

    type('H', 1000);
    type('He', 1200);
    type('Hel', 1900);
    type('Hello', 2600);
    expect(state.past).toHaveLength(1);
    expect(state.present.blocks[0]!.props.title).toBe('Hello');

    state = historyReducer(state, { type: 'undo' });
    expect(state.present.blocks[0]!.props.title).toBe('a');
  });

  it('starts a new step after a pause, for another field, or after undo', () => {
    let state = createHistory(doc('a'));
    const type = (props: Record<string, unknown>, at: number, key: string) =>
      (state = run(state, { type: 'props', id: 'a', props }, key, at));

    type({ title: 'One' }, 1000, 'a:title');
    type({ title: 'One two' }, 1000 + COALESCE_WINDOW_MS + 1, 'a:title'); // pause → new step
    expect(state.past).toHaveLength(2);
    type({ title: 'One two', text: 'x' }, 3000, 'a:text'); // other field → new step
    expect(state.past).toHaveLength(3);
    type({ title: 'One two', text: 'xy' }, 3100, 'a:text'); // same field, quick → merged
    expect(state.past).toHaveLength(3);

    state = historyReducer(state, { type: 'undo' });
    type({ title: 'One two', text: 'z' }, 3200, 'a:text'); // right after undo → its own step
    expect(state.past).toHaveLength(3);
    expect(canRedo(state)).toBe(false);

    // structural commands (no coalesce key) never merge
    state = run(state, { type: 'duplicate', id: 'a', newId: 'a2' }, undefined, 3300);
    state = run(state, { type: 'duplicate', id: 'a', newId: 'a3' }, undefined, 3310);
    expect(state.past).toHaveLength(5);
  });

  it(`keeps at least ${HISTORY_LIMIT} steps and caps the history there`, () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(50);
    let state = createHistory(doc('a'));
    const total = HISTORY_LIMIT + 25;
    for (let i = 1; i <= total; i++) {
      state = run(state, { type: 'props', id: 'a', props: { title: `v${i}` } });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);

    let undone = 0;
    while (canUndo(state)) {
      state = historyReducer(state, { type: 'undo' });
      undone++;
    }
    expect(undone).toBe(HISTORY_LIMIT);
    // the oldest reachable state is the one HISTORY_LIMIT steps back, not the original
    expect(state.present.blocks[0]!.props.title).toBe(`v${total - HISTORY_LIMIT}`);
    expect(state.future).toHaveLength(HISTORY_LIMIT);
  });

  it('replace is undoable, reset clears the history', () => {
    let state = createHistory(doc('a'));
    const other = doc('x', 'y');
    state = run(state, { type: 'replace', doc: other });
    expect(state.present).toBe(other);
    state = historyReducer(state, { type: 'undo' });
    expect(ids(state)).toEqual(['a']);

    state = historyReducer(state, { type: 'reset', doc: other });
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(0);
    expect(state.present).toBe(other);
  });
});

describe('diffBlocks / isDeepEqual', () => {
  it('compares JSON structurally, ignoring key order and undefined', () => {
    expect(isDeepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(isDeepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(isDeepEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(isDeepEqual(null, {})).toBe(false);
  });

  it('reports added, removed and changed blocks with the changed prop names', () => {
    const before = [block('a', { title: 'A', text: 'same' }), block('b', { title: 'B' }), block('c')];
    const after = [
      block('n', { title: 'New' }),
      { ...block('a', { title: 'A2', text: 'same' }), animation: 'fade-up' as const },
      block('c'),
    ];
    const diffs = diffBlocks(before, after);
    expect(diffs).toEqual([
      { id: 'n', type: 'heading', change: 'added', changes: [] },
      { id: 'a', type: 'heading', change: 'changed', changes: ['title', 'animation'] },
      { id: 'b', type: 'heading', change: 'removed', changes: [] },
    ]);
    expect(diffBlocks(before, before)).toEqual([]);
  });

  it('flags only the block that was dragged as moved', () => {
    const before = ['a', 'b', 'c', 'd'].map((id) => block(id));
    const after = ['b', 'c', 'd', 'a'].map((id) => block(id));
    expect(diffBlocks(before, after)).toEqual([
      { id: 'a', type: 'heading', change: 'changed', changes: ['position'] },
    ]);
  });
});
