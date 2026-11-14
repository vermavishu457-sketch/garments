/**
 * postMessage protocol between the editor (parent window) and the live preview
 * (iframe showing /preview/<pageId>). Both sides only accept messages from
 * their own origin and from the expected window.
 */
export type EditorMessage =
  | { source: 'pb-editor'; type: 'refresh' }
  | { source: 'pb-editor'; type: 'select'; id: string | null; scroll: boolean };

export type PreviewMessage =
  { source: 'pb-preview'; type: 'ready' } | { source: 'pb-preview'; type: 'select'; id: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function readEditorMessage(data: unknown): EditorMessage | null {
  if (!isObject(data) || data.source !== 'pb-editor') return null;
  if (data.type === 'refresh') return { source: 'pb-editor', type: 'refresh' };
  if (data.type === 'select' && (typeof data.id === 'string' || data.id === null)) {
    return { source: 'pb-editor', type: 'select', id: data.id, scroll: data.scroll === true };
  }
  return null;
}

export function readPreviewMessage(data: unknown): PreviewMessage | null {
  if (!isObject(data) || data.source !== 'pb-preview') return null;
  if (data.type === 'ready') return { source: 'pb-preview', type: 'ready' };
  if (data.type === 'select' && typeof data.id === 'string') {
    return { source: 'pb-preview', type: 'select', id: data.id };
  }
  return null;
}
