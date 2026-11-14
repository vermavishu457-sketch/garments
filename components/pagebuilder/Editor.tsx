'use client';

import {
  ArrowLeft,
  CalendarClock,
  CircleCheck,
  CloudOff,
  Ellipsis,
  ExternalLink,
  Eye,
  History,
  Link2,
  LoaderCircle,
  Monitor,
  Redo2,
  RotateCcw,
  Save,
  Settings2,
  Smartphone,
  Tablet,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { localeNames, localePath, type Locale } from '@/lib/i18n/routing';
import {
  createLanguageVersion,
  discardDraft,
  getPreviewLink,
  publishPage,
  saveDraft,
  saveSection,
  saveVersion,
  schedulePublish,
  translatePageToHindi,
} from '@/lib/pagebuilder/actions';
import {
  canRedo,
  canUndo,
  createHistory,
  historyReducer,
  type EditorCommand,
  type EditorDoc,
} from '@/lib/pagebuilder/history';
import { createBlock, getBlockDefinition } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import { performanceWarnings, settingsErrors, validateBlocks } from '@/lib/pagebuilder/validation';
import { cn, formatDate, uid } from '@/lib/utils';
import { BlockPicker } from './BlockPicker';
import { BlockTree, blockSummary } from './BlockTree';
import { Canvas, type Device } from './Canvas';
import { IconButton } from './fields/FieldRenderer';
import { HistoryPanel } from './HistoryPanel';
import { PageSettingsDrawer, type SeoContext, type SiblingInfo } from './PageSettingsDrawer';
import { PromptDialog, type PromptRequest } from './PromptDialog';
import { PropertiesPanel } from './PropertiesPanel';
import { readPreviewMessage, type EditorMessage } from './protocol';

/** Autosave: 600 ms after the last edit, and at least every 3 s while edits keep coming. */
const AUTOSAVE_DEBOUNCE_MS = 600;
const AUTOSAVE_MAX_WAIT_MS = 3000;
const AUTOSAVE_RETRY_MS = 8000;

export type EditorPageInfo = {
  id: string;
  slug: string;
  locale: Locale;
  status: 'draft' | 'published';
  /** built-in pages keep their address */
  slugLocked: boolean;
  isBuiltIn: boolean;
  publishedAt: string | null;
  scheduledAt: string | null;
  /** there is a live version or built-in content to go back to */
  canDiscard: boolean;
};

type Props = {
  page: EditorPageInfo;
  initialDoc: EditorDoc;
  /** a draft row exists → there are unpublished changes */
  hasDraft: boolean;
  previewPath: string;
  siblings: SiblingInfo[];
  isAdmin: boolean;
  aiConfigured: boolean;
  seo: SeoContext;
};

type Busy = 'publish' | 'translate' | 'sibling' | 'discard' | 'preview' | 'schedule' | null;
type Panel = 'blocks' | 'preview' | 'props';

const DEVICES: Array<{ id: Device; label: string; icon: typeof Monitor }> = [
  { id: 'desktop', label: 'Desktop', icon: Monitor },
  { id: 'tablet', label: 'Tablet', icon: Tablet },
  { id: 'mobile', label: 'Mobile', icon: Smartphone },
];

/**
 * The page builder. Three panels – sections · live canvas · properties – over
 * one document held in an undo/redo history. Every change is autosaved to
 * `page_drafts` and the canvas (an iframe showing the real server-rendered
 * page) is told to refresh, so the preview always shows the saved draft.
 */
export function PageEditor({
  page,
  initialDoc,
  hasDraft,
  previewPath,
  siblings,
  isAdmin,
  aiConfigured,
  seo,
}: Props) {
  const router = useRouter();
  const [history, dispatch] = useReducer(historyReducer, initialDoc, createHistory);
  const doc = history.present;

  const [selectedId, setSelectedId] = useState<string | null>(initialDoc.blocks[0]?.id ?? null);
  const [device, setDevice] = useState<Device>('desktop');
  const [panel, setPanel] = useState<Panel>('preview');
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [prompt, setPrompt] = useState<PromptRequest | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  /** bumps whenever the document changes "from outside" a field (undo, redo, restore, discard) */
  const [externalRev, setExternalRev] = useState(0);

  const [savedDoc, setSavedDoc] = useState<EditorDoc>(initialDoc);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** the document that is live; null = unknown (the page was opened with unpublished changes) */
  const [publishedDoc, setPublishedDoc] = useState<EditorDoc | null>(hasDraft ? null : initialDoc);
  const [meta, setMeta] = useState({
    status: page.status,
    slug: page.slug,
    publishedAt: page.publishedAt,
    scheduledAt: page.scheduledAt,
  });

  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const latestRef = useRef(doc);
  const savedRef = useRef(initialDoc);
  const selectedRef = useRef(selectedId);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const dirtySinceRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<() => Promise<boolean>>(async () => true);

  const issues = useMemo(() => validateBlocks(doc.blocks), [doc.blocks]);
  const invalidIds = useMemo(() => new Set(Object.keys(issues)), [issues]);
  const warnings = useMemo(() => performanceWarnings(doc.blocks), [doc.blocks]);
  const pageErrors = useMemo(() => settingsErrors(doc.settings), [doc.settings]);
  const selected = doc.blocks.find((block) => block.id === selectedId) ?? null;
  const firstVisibleId = doc.blocks.find((b) => b.visibility.desktop || b.visibility.mobile)?.id;
  const dirty = doc !== savedDoc;
  const hasChanges = publishedDoc === null || doc !== publishedDoc;
  const livePath = localePath(page.locale, meta.slug === 'home' ? '/' : `/${meta.slug}`);

  /* ---- preview messaging -------------------------------------------------------- */

  const postToPreview = useCallback((message: EditorMessage) => {
    frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, []);

  const select = useCallback(
    (id: string | null, scroll: boolean) => {
      setSelectedId(id);
      postToPreview({ source: 'pb-editor', type: 'select', id, scroll });
    },
    [postToPreview],
  );

  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = readPreviewMessage(event.data);
      if (!message) return;
      if (message.type === 'ready') {
        // (Re)loaded preview: tell it what is selected.
        postToPreview({ source: 'pb-editor', type: 'select', id: selectedRef.current, scroll: false });
      } else {
        setSelectedId(message.id);
        setPanel('props');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [postToPreview]);

  /* ---- autosave ----------------------------------------------------------------- */

  const flush = useCallback(async (): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    // One save at a time: wait for the running one, then save whatever is newer.
    while (inFlightRef.current) await inFlightRef.current;
    const snapshot = latestRef.current;
    if (snapshot === savedRef.current) return true;
    setSaving(true);
    const run = (async () => {
      try {
        const result = await saveDraft(page.id, snapshot);
        if (!result.ok) {
          setSaveError(result.error);
          return false;
        }
        savedRef.current = snapshot;
        dirtySinceRef.current = null;
        setSavedDoc(snapshot);
        setSaveError(null);
        // The draft is stored: re-render the real page from it (scroll position is kept).
        postToPreview({ source: 'pb-editor', type: 'refresh' });
        return true;
      } catch {
        setSaveError('Could not reach the server. Check your connection.');
        return false;
      } finally {
        inFlightRef.current = null;
        setSaving(false);
      }
    })();
    inFlightRef.current = run;
    const saved = await run;
    if (latestRef.current !== savedRef.current && !timerRef.current) {
      // Edits arrived while saving (or the save failed): go again.
      timerRef.current = setTimeout(
        () => void flushRef.current(),
        saved ? AUTOSAVE_DEBOUNCE_MS : AUTOSAVE_RETRY_MS,
      );
    }
    return saved;
  }, [page.id, postToPreview]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    latestRef.current = doc;
    if (doc === savedRef.current) return;
    const now = Date.now();
    dirtySinceRef.current ??= now;
    const wait = Math.max(
      0,
      Math.min(AUTOSAVE_DEBOUNCE_MS, AUTOSAVE_MAX_WAIT_MS - (now - dirtySinceRef.current)),
    );
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flushRef.current(), wait);
  }, [doc]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (latestRef.current !== savedRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  /** Flush before a server-side operation; tells the user when the draft could not be saved. */
  const ensureSaved = useCallback(async (): Promise<boolean> => {
    const saved = await flush();
    if (!saved) toast.error('The draft could not be saved, so this action was not started.');
    return saved;
  }, [flush]);

  /** Swap in a document that the server already holds (restore / discard) without re-saving it. */
  const adopt = useCallback(
    (next: EditorDoc, options: { published?: boolean } = {}) => {
      savedRef.current = next;
      setSavedDoc(next);
      if (options.published) setPublishedDoc(next);
      dispatch({ type: 'command', command: { type: 'replace', doc: next } });
      setExternalRev((rev) => rev + 1);
      postToPreview({ source: 'pb-editor', type: 'refresh' });
    },
    [postToPreview],
  );

  /* ---- commands ----------------------------------------------------------------- */

  const run = useCallback((command: EditorCommand, coalesce?: string) => {
    dispatch({ type: 'command', command, coalesce, at: Date.now() });
  }, []);
  const undo = useCallback(() => {
    dispatch({ type: 'undo' });
    setExternalRev((rev) => rev + 1);
  }, []);
  const redo = useCallback(() => {
    dispatch({ type: 'redo' });
    setExternalRev((rev) => rev + 1);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === 'z' && !event.shiftKey;
      const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!isUndo && !isRedo) return;
      // The rich-text editor keeps its own fine-grained undo while you are typing in it.
      if (event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
      event.preventDefault();
      if (isUndo) undo();
      else redo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  const insert = (block: BlockInstance) => {
    run({ type: 'add', block, index: pickerIndex ?? doc.blocks.length });
    setPickerIndex(null);
    select(block.id, true);
    setPanel('props');
  };

  const remove = (id: string) => {
    const index = doc.blocks.findIndex((block) => block.id === id);
    run({ type: 'remove', id });
    if (selectedId === id) select(doc.blocks[index + 1]?.id ?? doc.blocks[index - 1]?.id ?? null, false);
  };

  const duplicate = (id: string) => {
    const newId = uid('blk');
    run({ type: 'duplicate', id, newId });
    select(newId, true);
  };

  const askSaveSection = (id: string) => {
    const block = doc.blocks.find((b) => b.id === id);
    if (!block) return;
    const label = getBlockDefinition(block.type)?.label ?? block.type;
    setPrompt({
      title: 'Save as reusable section',
      description: 'Saved sections can be inserted on any page from “Add section → Saved sections”.',
      label: 'Name',
      initial: [label, blockSummary(block)].filter(Boolean).join(' – ').slice(0, 80),
      submitLabel: 'Save section',
      onSubmit: async (name) => {
        const result = await saveSection(name, block);
        if (result.ok) toast.success(result.message ?? 'Section saved');
        else toast.error(result.error);
      },
    });
  };

  /* ---- toolbar actions ---------------------------------------------------------- */

  const publish = async () => {
    const firstInvalid = doc.blocks.find((block) => invalidIds.has(block.id));
    if (firstInvalid) {
      select(firstInvalid.id, true);
      setPanel('props');
      return void toast.error('Fix the sections marked in red before publishing.');
    }
    if (Object.keys(pageErrors).length) {
      setSettingsOpen(true);
      return void toast.error('Check the page settings before publishing.');
    }
    if (doc.settings.translationPending) {
      return void toast.error('Review the AI translation and tick “I have reviewed this translation” first.');
    }
    if (!window.confirm(`Publish this page? ${livePath} will show this version within a few seconds.`))
      return;
    setBusy('publish');
    try {
      if (!(await ensureSaved())) return;
      const snapshot = savedRef.current;
      const result = await publishPage(page.id);
      if (!result.ok) return void toast.error(result.error);
      toast.success(result.message ?? 'Published');
      setPublishedDoc(snapshot);
      setMeta({
        status: 'published',
        slug: result.data.slug,
        publishedAt: result.data.publishedAt,
        scheduledAt: null,
      });
    } finally {
      setBusy(null);
    }
  };

  const askSaveVersion = () =>
    setPrompt({
      title: 'Save version',
      description: 'Keeps a named snapshot of the draft in the history. It does not change the live page.',
      label: 'Label',
      placeholder: 'e.g. Before Diwali changes',
      submitLabel: 'Save version',
      optional: true,
      onSubmit: async (label) => {
        if (!(await ensureSaved())) return;
        const result = await saveVersion(page.id, label);
        if (result.ok) toast.success(result.message ?? 'Version saved');
        else toast.error(result.error);
      },
    });

  const discard = async () => {
    if (
      !window.confirm(
        meta.status === 'published'
          ? 'Discard all unpublished changes and go back to the live version?'
          : 'Discard all changes and go back to the built-in content of this page?',
      )
    )
      return;
    setBusy('discard');
    try {
      // Let a running autosave finish so it cannot recreate the draft afterwards.
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      while (inFlightRef.current) await inFlightRef.current;
      const result = await discardDraft(page.id);
      if (!result.ok) return void toast.error(result.error);
      adopt(result.data.doc, { published: true });
      setMeta((current) => ({ ...current, scheduledAt: null }));
      toast.success('Draft discarded. Undo (Ctrl+Z) brings your changes back.');
    } finally {
      setBusy(null);
    }
  };

  const openPreview = async (mode: 'open' | 'copy') => {
    // Open the tab synchronously (inside the click) so popup blockers allow it.
    const tab = mode === 'open' ? window.open('', '_blank') : null;
    setBusy('preview');
    try {
      const saved = await ensureSaved();
      const result = saved ? await getPreviewLink(page.id) : null;
      if (!result?.ok) {
        tab?.close();
        if (result) toast.error(result.error);
        return;
      }
      if (mode === 'copy' || !tab) {
        await navigator.clipboard.writeText(result.data.url);
        toast.success('Preview link copied. It works for 7 days, without a login.');
      } else {
        tab.location.href = result.data.url;
      }
    } catch {
      tab?.close();
      toast.error('Could not create the preview link.');
    } finally {
      setBusy(null);
    }
  };

  const schedule = async (when: string | null) => {
    setBusy('schedule');
    try {
      if (when && !(await ensureSaved())) return;
      const result = await schedulePublish(page.id, when);
      if (!result.ok) return void toast.error(result.error);
      toast.success(result.message ?? 'Saved');
      setMeta((current) => ({ ...current, scheduledAt: result.data.scheduledAt }));
      setScheduleOpen(false);
    } finally {
      setBusy(null);
    }
  };

  const translate = async () => {
    if (
      page.locale === 'hi' &&
      !window.confirm(
        'Replace this Hindi draft with a new AI translation of the English page? The current draft is kept in History.',
      )
    )
      return;
    setBusy('translate');
    try {
      if (!(await ensureSaved())) return;
      const result = await translatePageToHindi(page.id);
      if (!result.ok) return void toast.error(result.error);
      toast.success(result.message ?? 'Hindi draft created');
      // The Hindi editor must start from the freshly translated draft: a different
      // page id remounts the editor; on the Hindi page itself a reload does.
      if (result.data.id === page.id) window.location.reload();
      else router.push(`/admin/pages/${result.data.id}`);
    } finally {
      setBusy(null);
    }
  };

  const createSibling = async () => {
    setBusy('sibling');
    try {
      if (!(await ensureSaved())) return;
      const result = await createLanguageVersion(page.id);
      if (!result.ok) return void toast.error(result.error);
      router.push(`/admin/pages/${result.data.id}`);
    } finally {
      setBusy(null);
    }
  };

  const back = async () => {
    await flush();
    router.push('/admin/pages');
    router.refresh();
  };

  /* ---- render ------------------------------------------------------------------- */

  const statusBadge =
    meta.status !== 'published' ? (
      <Badge variant="warning">
        {page.isBuiltIn ? 'Draft · built-in version is live' : 'Draft · not published'}
      </Badge>
    ) : hasChanges ? (
      <Badge variant="info">Unpublished changes</Badge>
    ) : (
      <Badge variant="success">Published</Badge>
    );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background text-foreground">
      {/* Toolbar */}
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border bg-card px-2 py-1.5 sm:px-3">
        <IconButton label="Back to all pages" onClick={() => void back()}>
          <ArrowLeft />
        </IconButton>
        <div className="mr-auto min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <span className="truncate">{doc.settings.title || 'Untitled page'}</span>
            <Badge variant="outline" className="uppercase">
              {page.locale}
            </Badge>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span className="truncate">{livePath}</span>
            {statusBadge}
            {meta.scheduledAt ? (
              <Badge variant="neutral">Scheduled · {formatDate(meta.scheduledAt, 'en', 'datetime')}</Badge>
            ) : null}
          </p>
        </div>

        <div className="flex items-center" role="group" aria-label="History">
          <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo(history)} onClick={undo}>
            <Undo2 />
          </IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" disabled={!canRedo(history)} onClick={redo}>
            <Redo2 />
          </IconButton>
        </div>

        <div
          className="hidden items-center rounded-md bg-foreground/[0.06] p-0.5 md:flex"
          role="group"
          aria-label="Preview width"
        >
          {DEVICES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={device === id}
              aria-label={`${label} preview`}
              title={label}
              className={cn(
                'grid size-8 place-items-center rounded text-muted-foreground transition-colors hover:text-foreground',
                device === id && 'bg-card text-foreground shadow-soft',
              )}
              onClick={() => setDevice(id)}
            >
              <Icon className="size-4" aria-hidden="true" />
            </button>
          ))}
        </div>

        <SaveIndicator saving={saving} dirty={dirty} error={saveError} onRetry={() => void flush()} />

        <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}>
          <Settings2 aria-hidden="true" />
          <span className="max-sm:sr-only">Settings</span>
          {Object.keys(pageErrors).length ? (
            <span className="size-2 rounded-full bg-destructive" aria-label="has problems" />
          ) : null}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(true)}>
          <History aria-hidden="true" />
          <span className="max-sm:sr-only">History</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          loading={busy === 'preview'}
          onClick={() => void openPreview('open')}
        >
          <Eye aria-hidden="true" />
          <span className="max-sm:sr-only">Preview</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label="More actions">
              <Ellipsis />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={askSaveVersion}>
              <Save aria-hidden="true" />
              Save version…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setScheduleOpen(true)}>
              <CalendarClock aria-hidden="true" />
              Schedule publish…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void openPreview('copy')}>
              <Link2 aria-hidden="true" />
              Copy shareable preview link
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={livePath} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" />
                View live page
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              disabled={!page.canDiscard || !hasChanges || busy !== null}
              onSelect={() => void discard()}
            >
              <RotateCcw aria-hidden="true" />
              Discard draft
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="brand"
          size="sm"
          loading={busy === 'publish'}
          disabled={busy !== null || (meta.status === 'published' && !hasChanges)}
          onClick={() => void publish()}
        >
          Publish
        </Button>
      </header>

      {/* Banners */}
      {doc.settings.translationPending ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950"
        >
          <p className="min-w-0 flex-1">
            <strong>AI translation – review needed.</strong> This Hindi text was drafted by AI and is not
            shown on the site. Read and correct it, then confirm.
          </p>
          <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
            <Checkbox
              checked={false}
              onCheckedChange={(checked) =>
                checked === true ? run({ type: 'settings', patch: { translationPending: false } }) : undefined
              }
            />
            I have reviewed this translation
          </label>
        </div>
      ) : null}
      {warnings.length ? (
        <details className="border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-sm text-amber-950">
          <summary className="flex min-h-8 cursor-pointer items-center gap-2 font-medium">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            {warnings.length} performance / accessibility warning{warnings.length === 1 ? '' : 's'}
            <span className="font-normal text-amber-900/80">– show</span>
          </summary>
          <ul className="space-y-1 pb-2 pl-6 pt-1">
            {warnings.map((warning) => (
              <li key={warning.code} className="flex flex-wrap items-baseline gap-x-2">
                <span>{warning.message}</span>
                {warning.blockIds[0] ? (
                  <button
                    type="button"
                    className="font-semibold underline underline-offset-2"
                    onClick={() => {
                      select(warning.blockIds[0] ?? null, true);
                      setPanel('props');
                    }}
                  >
                    Show section
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {/* Phone / tablet: one panel at a time */}
      <div
        className="grid grid-cols-3 border-b border-border bg-card lg:hidden"
        role="tablist"
        aria-label="Editor panels"
      >
        {(
          [
            ['blocks', `Sections (${doc.blocks.length})`],
            ['preview', 'Preview'],
            ['props', 'Edit'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={panel === id}
            className={cn(
              'min-h-11 border-b-2 text-sm font-semibold',
              panel === id ? 'border-ink text-foreground' : 'border-transparent text-muted-foreground',
            )}
            onClick={() => setPanel(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Three panels */}
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Sections"
          className={cn(
            'w-full shrink-0 overflow-y-auto border-border bg-paper-200/60 lg:block lg:w-[19rem] lg:border-r',
            panel !== 'blocks' && 'hidden',
          )}
        >
          <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Sections · drag to reorder
          </p>
          <BlockTree
            blocks={doc.blocks}
            selectedId={selectedId}
            invalidIds={invalidIds}
            onSelect={(id) => {
              select(id, true);
              setPanel('props');
            }}
            onMove={(from, to) => run({ type: 'move', from, to })}
            onInsert={setPickerIndex}
            onDuplicate={duplicate}
            onDelete={remove}
            onSaveSection={askSaveSection}
            onVisibility={(id, target, visible) =>
              run({
                type: 'block',
                id,
                patch: {
                  visibility: {
                    ...(doc.blocks.find((b) => b.id === id)?.visibility ?? { desktop: true, mobile: true }),
                    [target]: visible,
                  },
                },
              })
            }
          />
        </aside>

        <main className={cn('min-w-0 flex-1 lg:flex', panel === 'preview' ? 'flex' : 'hidden')}>
          <Canvas src={previewPath} device={device} frameRef={frameRef} />
        </main>

        <aside
          aria-label="Section settings"
          className={cn(
            'w-full shrink-0 overflow-y-auto border-border bg-card lg:block lg:w-[23rem] lg:border-l',
            panel !== 'props' && 'hidden',
          )}
        >
          <PropertiesPanel
            block={selected}
            isFirst={selected !== null && selected.id === firstVisibleId}
            issues={selected ? (issues[selected.id] ?? []) : []}
            isAdmin={isAdmin}
            externalRev={externalRev}
            onProps={(props, coalesce) =>
              selected ? run({ type: 'props', id: selected.id, props }, coalesce) : undefined
            }
            onBlock={(patch, coalesce) =>
              selected ? run({ type: 'block', id: selected.id, patch }, coalesce) : undefined
            }
          />
        </aside>
      </div>

      <BlockPicker
        open={pickerIndex !== null}
        onOpenChange={(open) => (open ? undefined : setPickerIndex(null))}
        isAdmin={isAdmin}
        onPick={(type) => insert(createBlock(type))}
        onPickSaved={(block) => insert({ ...block, id: uid('blk'), style: { ...block.style, anchor: '' } })}
      />
      <PageSettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={doc.settings}
        errors={pageErrors}
        onChange={(patch, coalesce) => run({ type: 'settings', patch }, coalesce)}
        locale={page.locale}
        slugLocked={page.slugLocked}
        siblings={siblings}
        seo={seo}
        aiConfigured={aiConfigured}
        translating={busy === 'translate'}
        creatingSibling={busy === 'sibling'}
        onTranslate={() => void translate()}
        onCreateSibling={() => void createSibling()}
      />
      <HistoryPanel
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        pageId={page.id}
        previewPath={previewPath}
        currentBlocks={doc.blocks}
        flush={ensureSaved}
        onRestored={(blocks) => adopt({ blocks, settings: savedRef.current.settings })}
        requestPrompt={setPrompt}
      />
      <ScheduleDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        scheduledAt={meta.scheduledAt}
        busy={busy === 'schedule'}
        language={localeNames[page.locale]}
        onSchedule={(when) => void schedule(when)}
      />
      <PromptDialog request={prompt} onClose={() => setPrompt(null)} />
    </div>
  );
}

function SaveIndicator({
  saving,
  dirty,
  error,
  onRetry,
}: {
  saving: boolean;
  dirty: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const base = 'flex items-center gap-1.5 px-1 text-xs';
  if (saving) {
    return (
      <p role="status" className={cn(base, 'text-muted-foreground')}>
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
        Saving…
      </p>
    );
  }
  if (error && dirty) {
    return (
      <p role="alert" className={cn(base, 'font-medium text-destructive')} title={error}>
        <CloudOff className="size-3.5" aria-hidden="true" />
        <span className="max-w-[14rem] truncate">Not saved: {error}</span>
        <button type="button" className="underline underline-offset-2" onClick={onRetry}>
          Retry
        </button>
      </p>
    );
  }
  return (
    <p role="status" className={cn(base, 'text-muted-foreground')}>
      {dirty ? null : <CircleCheck className="size-3.5 text-emerald-600" aria-hidden="true" />}
      {dirty ? 'Unsaved changes…' : 'Draft saved'}
    </p>
  );
}

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ScheduleDialog({
  open,
  onOpenChange,
  scheduledAt,
  busy,
  language,
  onSchedule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scheduledAt: string | null;
  busy: boolean;
  language: string;
  onSchedule: (when: string | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {open ? (
          <ScheduleForm scheduledAt={scheduledAt} busy={busy} language={language} onSchedule={onSchedule} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleForm({
  scheduledAt,
  busy,
  language,
  onSchedule,
}: {
  scheduledAt: string | null;
  busy: boolean;
  language: string;
  onSchedule: (when: string | null) => void;
}) {
  const [value, setValue] = useState(scheduledAt ? toLocalInput(scheduledAt) : '');
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const date = new Date(value);
        if (value === '' || Number.isNaN(date.getTime())) return void toast.error('Choose a date and time.');
        onSchedule(date.toISOString());
      }}
    >
      <DialogHeader>
        <DialogTitle>Schedule publish</DialogTitle>
        <DialogDescription>
          The {language} draft, as it is at that moment, goes live automatically (checked every few minutes).
          It must pass the same checks as Publish.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <label htmlFor="pb-schedule-at" className="block text-sm font-medium">
          Publish at (your local time)
        </label>
        <Input
          id="pb-schedule-at"
          type="datetime-local"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {scheduledAt ? (
          <p className="text-xs text-muted-foreground">
            Currently scheduled for {formatDate(scheduledAt, 'en', 'datetime')} (IST).
          </p>
        ) : null}
      </div>
      <DialogFooter>
        {scheduledAt ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => onSchedule(null)}>
            Cancel schedule
          </Button>
        ) : null}
        <Button type="submit" loading={busy}>
          Schedule
        </Button>
      </DialogFooter>
    </form>
  );
}
