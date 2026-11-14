'use client';

import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RemoveFormatting,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const normalise = (editor: Editor) => (editor.isEmpty ? '' : editor.getHTML());

/** Accept what the server-side sanitiser accepts: http(s), mailto, tel and site-relative links. */
function cleanHref(input: string): string | null {
  const href = input.trim();
  if (!href) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(href) || href.startsWith('/')) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null; // javascript:, data: …
  return `https://${href}`;
}

/**
 * CONTRACT (implemented by the admin content module): TipTap rich-text editor producing HTML
 * (headings, bold/italic, lists, links, blockquote). When `name` is set a hidden input carries the HTML
 * so it works inside <ActionForm>. Output is sanitised again on the server (lib/sanitize.ts).
 *
 * Notes
 *  · TipTap 3's StarterKit already bundles Link + Underline, so they are configured there
 *    (registering Link twice would warn).
 *  · The table extension is not installed, so pasted tables are flattened to paragraphs.
 *    Tables written as HTML elsewhere (e.g. the Custom HTML block) still pass the sanitiser.
 *  · `immediatelyRender: false` keeps server and client markup identical (no hydration mismatch).
 */
export function RichTextEditor({
  value,
  onChange,
  name,
  placeholder,
  minHeight = 220,
}: {
  value: string;
  onChange?: (html: string) => void;
  name?: string;
  placeholder?: string;
  minHeight?: number;
}) {
  const [html, setHtml] = useState(value);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        codeBlock: false, // <pre> is not in the sanitiser allow-list
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          HTMLAttributes: { rel: null, target: null }, // rel/target are added by the sanitiser for external links
        },
      }),
    ],
    content: value,
    editorProps: {
      attributes: {
        class: 'prose-site min-w-0 px-4 py-3 outline-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': placeholder ?? 'Rich text',
      },
    },
    onUpdate: ({ editor: instance }) => {
      const next = normalise(instance);
      setHtml(next);
      onChange?.(next);
    },
  });

  // Controlled from outside (form reset, switching the language being edited): adopt the new value.
  // `emitUpdate` runs onUpdate, which refreshes the hidden input and hands the parent the normalised HTML.
  useEffect(() => {
    if (!editor || value === normalise(editor)) return;
    editor.commands.setContent(value, { emitUpdate: true });
  }, [editor, value]);

  const state = useEditorState({
    editor,
    selector: ({ editor: instance }) =>
      instance
        ? {
            h2: instance.isActive('heading', { level: 2 }),
            h3: instance.isActive('heading', { level: 3 }),
            bold: instance.isActive('bold'),
            italic: instance.isActive('italic'),
            bulletList: instance.isActive('bulletList'),
            orderedList: instance.isActive('orderedList'),
            blockquote: instance.isActive('blockquote'),
            link: instance.isActive('link'),
            canUndo: instance.can().undo(),
            canRedo: instance.can().redo(),
            empty: instance.isEmpty,
          }
        : null,
  });

  function editLink() {
    if (!editor) return;
    const previous = (editor.getAttributes('link').href as string | undefined) ?? '';
    const input = window.prompt('Link URL (leave empty to remove the link)', previous);
    if (input === null) return;
    const href = cleanHref(input);
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!href) {
      chain.unsetLink().run();
      if (input.trim()) window.alert('Only http(s), mailto, tel or site links like /products are allowed.');
    } else {
      chain.setLink({ href }).run();
    }
  }

  const run = (command: (instance: Editor) => void) => () => {
    if (editor) command(editor);
  };

  const groups: Array<
    Array<{ label: string; Icon: LucideIcon; active?: boolean; disabled?: boolean; onClick: () => void }>
  > = [
    [
      {
        label: 'Heading 2',
        Icon: Heading2,
        active: Boolean(state?.h2),
        onClick: run((e) => e.chain().focus().toggleHeading({ level: 2 }).run()),
      },
      {
        label: 'Heading 3',
        Icon: Heading3,
        active: Boolean(state?.h3),
        onClick: run((e) => e.chain().focus().toggleHeading({ level: 3 }).run()),
      },
    ],
    [
      {
        label: 'Bold',
        Icon: Bold,
        active: Boolean(state?.bold),
        onClick: run((e) => e.chain().focus().toggleBold().run()),
      },
      {
        label: 'Italic',
        Icon: Italic,
        active: Boolean(state?.italic),
        onClick: run((e) => e.chain().focus().toggleItalic().run()),
      },
      { label: 'Link', Icon: LinkIcon, active: Boolean(state?.link), onClick: editLink },
    ],
    [
      {
        label: 'Bullet list',
        Icon: List,
        active: Boolean(state?.bulletList),
        onClick: run((e) => e.chain().focus().toggleBulletList().run()),
      },
      {
        label: 'Numbered list',
        Icon: ListOrdered,
        active: Boolean(state?.orderedList),
        onClick: run((e) => e.chain().focus().toggleOrderedList().run()),
      },
      {
        label: 'Quote',
        Icon: Quote,
        active: Boolean(state?.blockquote),
        onClick: run((e) => e.chain().focus().toggleBlockquote().run()),
      },
    ],
    [
      {
        label: 'Clear formatting',
        Icon: RemoveFormatting,
        onClick: run((e) => e.chain().focus().unsetAllMarks().clearNodes().run()),
      },
      {
        label: 'Undo',
        Icon: Undo2,
        disabled: !state?.canUndo,
        onClick: run((e) => e.chain().focus().undo().run()),
      },
      {
        label: 'Redo',
        Icon: Redo2,
        disabled: !state?.canRedo,
        onClick: run((e) => e.chain().focus().redo().run()),
      },
    ],
  ];

  return (
    <div className="rounded-md border border-input bg-card shadow-sm focus-within:border-foreground focus-within:ring-2 focus-within:ring-ring/30">
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-border px-1.5 py-1.5"
      >
        {groups.map((group, index) => (
          <div
            key={index}
            className={cn('flex items-center gap-0.5', index > 0 && 'border-l border-border pl-1')}
          >
            {group.map(({ label, Icon, active, disabled, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                disabled={!editor || disabled}
                aria-label={label}
                // toggles expose their state; one-shot commands (undo, clear …) have no pressed state
                aria-pressed={active === undefined ? undefined : active}
                title={label}
                className={cn(
                  'grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground disabled:pointer-events-none disabled:opacity-40',
                  active && 'bg-ink text-paper hover:bg-ink hover:text-paper',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="relative cursor-text" style={{ minHeight }} onClick={() => editor?.commands.focus()}>
        {placeholder && (state?.empty ?? !value) ? (
          <p
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-3 text-[1.0625rem] text-muted-foreground"
          >
            {placeholder}
          </p>
        ) : null}
        <EditorContent editor={editor} />
      </div>
      {name ? <input type="hidden" name={name} value={html} /> : null}
    </div>
  );
}
