'use client';

/**
 * CONTRACT (implemented by the admin content module): TipTap rich-text editor producing HTML
 * (headings, bold/italic, lists, links, blockquote, tables). When `name` is set a hidden input carries the HTML
 * so it works inside <ActionForm>. Output is sanitised again on the server (lib/sanitize.ts).
 */
export function RichTextEditor(_props: {
  value: string;
  onChange?: (html: string) => void;
  name?: string;
  placeholder?: string;
  minHeight?: number;
}) {
  return null;
}
