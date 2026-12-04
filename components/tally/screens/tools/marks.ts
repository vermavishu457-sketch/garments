/**
 * Line selection in reports (SPEC §4.6 / §6.5) for the Trial Balance, Group Summary, Balance
 * Sheet and Profit & Loss — the same keys as the Day Book and Stock Summary:
 *
 *   Space / Shift+Space    select / deselect the line and move down
 *   Shift+Down / Shift+Up  select the line and move down / up
 *   Ctrl+Space             select all (again: deselect all)
 *   Ctrl+R                 with lines selected: hide all of them (Ctrl+U / Alt+U restore)
 */

export interface MarkSet {
  set: ReadonlySet<string>;
  toggle(key: string): void;
  add(key: string): void;
  clear(): void;
}

/** Handles a selection key; true when it was one. `hide` hides one line (Ctrl+R on a selection). */
export function handleMarkKey(
  combo: string,
  key: string | null,
  keys: readonly string[],
  marked: MarkSet,
  setCursor: (key: string | null) => void,
  hide?: (key: string) => void,
): boolean {
  const i = key ? keys.indexOf(key) : -1;
  switch (combo) {
    case 'Space':
    case 'Shift+Space':
      if (key) {
        marked.toggle(key);
        if (i >= 0 && i < keys.length - 1) setCursor(keys[i + 1]!);
      }
      return true;
    case 'Shift+Down':
    case 'Shift+Up':
      if (key) {
        if (!marked.set.has(key)) marked.add(key);
        const next = keys[combo === 'Shift+Down' ? i + 1 : i - 1];
        if (next) setCursor(next);
      }
      return true;
    case 'Ctrl+Space':
      if (keys.length && keys.every((k) => marked.set.has(k))) marked.clear();
      else for (const k of keys) marked.add(k);
      return true;
    case 'Ctrl+R': {
      if (!hide || marked.set.size === 0) return false;
      const chosen = keys.filter((k) => marked.set.has(k));
      const after = keys.slice(i + 1).find((k) => !marked.set.has(k));
      const before = [...keys.slice(0, Math.max(0, i))].reverse().find((k) => !marked.set.has(k));
      for (const k of chosen) hide(k);
      marked.clear();
      setCursor(after ?? before ?? null);
      return true;
    }
  }
  return false;
}
