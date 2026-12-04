'use client';

/**
 * Keyboard core for the Tally UI.
 *
 * ONE window-level keydown listener (capture phase) dispatches every key.
 *
 *  · LAYERS: the app is layer 0. Every dialog / dropdown menu renders inside
 *    <KeyLayer>, which opens a new layer above. Only scopes in the TOP layer
 *    receive keys, so an open dialog owns the keyboard completely (including its
 *    own forms and lists), and nothing underneath reacts.
 *  · Inside a layer, scopes are tried by PRIORITY (higher first; ties → most
 *    recently registered first). A `modal` scope stops lower scopes in its layer.
 *  · A handler returns `true` when it consumed the key → preventDefault.
 *  · Scopes of screens that are not on top of the navigation stack are inactive.
 *
 * Combos are normalised strings: "F2", "Alt+F2", "Ctrl+A", "Alt+K", "Enter",
 * "Esc", "Up", "Down", "Left", "Right", "PageUp", "Home", "Space", "Backspace",
 * "Tab", "Shift+Tab", "Shift+Enter", "Ctrl+Alt+B" … and printable characters as
 * the character itself ("a", "A", "1", ":").
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface KeyInfo {
  combo: string;
  /** Printable character, if any (no Ctrl/Alt). */
  char: string | null;
  event: KeyboardEvent;
  /** True when the key originated inside a text input / textarea. */
  inInput: boolean;
}

export type KeyHandler = (key: KeyInfo) => boolean | void;

/** Scope priorities: higher gets the key first (ties: most recently registered first). */
export const PRIORITY = {
  global: 0,
  screen: 10,
  form: 20,
  field: 30,
  popup: 50,
  menu: 60,
  dialog: 100,
} as const;

interface Scope {
  id: number;
  layer: number;
  priority: number;
  handler: { current: KeyHandler };
  active: { current: boolean };
  modal: boolean;
}

const NAMED: Record<string, string> = {
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Spacebar: 'Space',
};

export function comboOf(e: KeyboardEvent): { combo: string; char: string | null } {
  let key = NAMED[e.key] ?? e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  // With Alt/Ctrl held, e.key can be a special character (macOS Option) — use the physical key.
  if ((ctrl || alt) && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if ((ctrl || alt) && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
  const printable = key.length === 1;
  const char = printable && !ctrl && !alt ? key : null;
  if (char) return { combo: char, char };
  if (key.length === 1) key = key.toUpperCase();
  const parts: string[] = [];
  if (ctrl) parts.push('Ctrl');
  if (alt) parts.push('Alt');
  if (e.shiftKey && !printable) parts.push('Shift');
  parts.push(key);
  return { combo: parts.join('+'), char: null };
}

/** Browser shortcuts we always swallow inside the app (Tally owns these keys). */
const ALWAYS_PREVENT = new Set<string>([
  ...Array.from({ length: 11 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 12 }, (_, i) => `Ctrl+F${i + 1}`),
  ...Array.from({ length: 12 }, (_, i) => `Alt+F${i + 1}`),
  ...'ABDEFGHIJKLMOPQRSUY'.split('').map((c) => `Ctrl+${c}`),
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').map((c) => `Alt+${c}`),
]);

class KeyDispatcher {
  private scopes: Scope[] = [];
  private layers: number[] = [0];
  private nextId = 1;
  private nextLayer = 1;
  private attached = false;
  /** Called for keys nobody handled (dev diagnostics / tests). */
  onUnhandled: ((info: KeyInfo) => void) | null = null;

  register(scope: Omit<Scope, 'id'>): () => void {
    const s: Scope = { ...scope, id: this.nextId++ };
    this.scopes.push(s);
    this.scopes.sort((a, b) => a.priority - b.priority || a.id - b.id);
    this.attach();
    return () => {
      this.scopes = this.scopes.filter((x) => x !== s);
    };
  }

  /** Reserve a layer id (pure: safe to call during render). */
  allocLayer(): number {
    return this.nextLayer++;
  }

  /** Make a layer live; returns its closer. */
  openLayer(id: number): () => void {
    this.layers.push(id);
    return () => {
      this.layers = this.layers.filter((l) => l !== id);
    };
  }

  get topLayer(): number {
    return Math.max(...this.layers);
  }

  private attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  detach(): void {
    if (!this.attached) return;
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.attached = false;
  }

  private dispatch(info: KeyInfo): boolean {
    const top = this.topLayer;
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const scope = this.scopes[i]!;
      if (scope.layer !== top || !scope.active.current) continue;
      let handled = false;
      try {
        handled = scope.handler.current(info) === true;
      } catch (error) {
        console.error('[tally] key handler failed', error);
        handled = true;
      }
      if (handled) return true;
      if (scope.modal) return false;
    }
    return false;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.key === 'Unidentified' || event.key === 'Dead' || event.key === 'Process')
      return;
    if (
      ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock'].includes(event.key)
    )
      return;
    const { combo, char } = comboOf(event);
    const target = event.target as HTMLElement | null;
    const inInput = Boolean(
      target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable),
    );
    const info: KeyInfo = { combo, char, event, inInput };
    if (this.dispatch(info)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (ALWAYS_PREVENT.has(combo)) event.preventDefault();
    this.onUnhandled?.(info);
  };

  /** Dispatch a synthetic key (button-bar clicks reuse the keyboard path). */
  press(combo: string): boolean {
    const event = typeof KeyboardEvent !== 'undefined' ? new KeyboardEvent('keydown') : ({} as KeyboardEvent);
    return this.dispatch({ combo, char: null, inInput: false, event });
  }
}

export const keyDispatcher = new KeyDispatcher();

/** Whether the surrounding screen is the visible (top) one. Screens below the top get `false`. */
export const ScreenActiveContext = createContext(true);
const LayerContext = createContext(0);

/**
 * Register a key handler for the lifetime of the component.
 * Inactive when the surrounding screen is not on top (or `opts.active` is false).
 */
export function useKeys(
  handler: KeyHandler,
  opts: { active?: boolean; modal?: boolean; priority?: number } = {},
): void {
  const screenActive = useContext(ScreenActiveContext);
  const layer = useContext(LayerContext);
  const handlerRef = useRef(handler);
  const activeRef = useRef(screenActive && opts.active !== false);
  useLayoutEffect(() => {
    handlerRef.current = handler;
    activeRef.current = screenActive && opts.active !== false;
  });
  const modal = Boolean(opts.modal);
  const priority = opts.priority ?? PRIORITY.screen;
  useEffect(
    () => keyDispatcher.register({ handler: handlerRef, active: activeRef, modal, priority, layer }),
    [modal, priority, layer],
  );
}

/** Opens a keyboard layer above everything rendered so far (dialogs, dropdown menus). */
export function KeyLayer({ children }: { children: ReactNode }) {
  const [id] = useState(() => keyDispatcher.allocLayer());
  useLayoutEffect(() => keyDispatcher.openLayer(id), [id]);
  return (
    <LayerContext.Provider value={id}>
      <ScreenActiveContext.Provider value={true}>{children}</ScreenActiveContext.Provider>
    </LayerContext.Provider>
  );
}
