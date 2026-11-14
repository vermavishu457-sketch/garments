'use client';

import { ExternalLink, GitCompare, Pencil, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import { getVersionBlocks, listPageVersions, renameVersion, restoreVersion } from '@/lib/pagebuilder/actions';
import { diffBlocks, type BlockDiff, type VersionSummary } from '@/lib/pagebuilder/history';
import { getBlockDefinition } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import { formatDate } from '@/lib/utils';
import type { PromptRequest } from './PromptDialog';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageId: string;
  previewPath: string;
  /** the draft being edited – what "compare with current" compares against */
  currentBlocks: BlockInstance[];
  /** make sure the autosave is flushed before a server-side operation; false = could not save */
  flush: () => Promise<boolean>;
  onRestored: (blocks: BlockInstance[]) => void;
  requestPrompt: (request: PromptRequest) => void;
};

/**
 * Version history: every Publish, every "Save version" and every automatic
 * safety snapshot. View, compare with the current draft, label, restore.
 * Restoring never deletes anything – it creates a new version and loads it
 * into the draft; it goes live on the next Publish.
 */
export function HistoryPanel(props: Props) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="right" className="max-w-lg">
        <SheetHeader>
          <SheetTitle>Version history</SheetTitle>
          <SheetDescription>
            Each publish creates a version. Restoring one loads it into the draft – nothing is lost.
          </SheetDescription>
        </SheetHeader>
        {props.open ? <HistoryBody {...props} /> : null}
      </SheetContent>
    </Sheet>
  );
}

const CHANGE_LABEL: Record<BlockDiff['change'], string> = {
  added: 'Added since',
  removed: 'Removed since',
  changed: 'Changed',
};
const CHANGE_TONE = { added: 'success', removed: 'danger', changed: 'info' } as const;

function HistoryBody({ pageId, previewPath, currentBlocks, flush, onRestored, requestPrompt }: Props) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{ versionNumber: number; diffs: BlockDiff[] } | null>(null);

  // Bumping `reloadKey` re-runs the load (after a rename or a restore).
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((key) => key + 1);
  useEffect(() => {
    let alive = true;
    void listPageVersions(pageId).then((result) => {
      if (!alive) return;
      if (result.ok) {
        setVersions(result.data);
        setError(null);
      } else setError(result.error);
    });
    return () => {
      alive = false;
    };
  }, [pageId, reloadKey]);

  const compare = async (version: VersionSummary) => {
    setBusy(version.id);
    const result = await getVersionBlocks(pageId, version.id);
    setBusy(null);
    if (!result.ok) return void toast.error(result.error);
    setComparison({
      versionNumber: version.versionNumber,
      diffs: diffBlocks(result.data.blocks, currentBlocks),
    });
  };

  const restore = async (version: VersionSummary) => {
    if (
      !window.confirm(
        `Load version ${version.versionNumber} into the draft? Your current draft is saved as its own version first, so you can come back to it.`,
      )
    )
      return;
    setBusy(version.id);
    const saved = await flush();
    const result = saved ? await restoreVersion(pageId, version.id) : null;
    setBusy(null);
    if (!result) return;
    if (!result.ok) return void toast.error(result.error);
    toast.success(result.message ?? 'Version restored into the draft');
    onRestored(result.data.blocks);
    setComparison(null);
    reload();
  };

  const rename = (version: VersionSummary) =>
    requestPrompt({
      title: `Label for version ${version.versionNumber}`,
      label: 'Label',
      initial: version.label ?? '',
      placeholder: 'e.g. Diwali offer banner',
      submitLabel: 'Save label',
      optional: true,
      onSubmit: async (label) => {
        const result = await renameVersion(pageId, version.id, label);
        if (result.ok) {
          toast.success('Label saved');
          reload();
        } else toast.error(result.error);
      },
    });

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (versions === null)
    return <p className="py-8 text-center text-sm text-muted-foreground">Loading versions…</p>;
  if (versions.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No versions yet. The first one is created when you publish or choose “Save version”.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {comparison ? (
        <section className="rounded-lg border border-border p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-sans text-sm font-semibold tracking-normal">
              Version {comparison.versionNumber} → current draft
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setComparison(null)}>
              Close
            </Button>
          </div>
          {comparison.diffs.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              No differences – the draft matches this version.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {comparison.diffs.map((diff) => (
                <li
                  key={`${diff.change}-${diff.id}`}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                >
                  <Badge variant={CHANGE_TONE[diff.change]}>{CHANGE_LABEL[diff.change]}</Badge>
                  <span className="font-medium">{getBlockDefinition(diff.type)?.label ?? diff.type}</span>
                  {diff.changes.length ? (
                    <span className="text-xs text-muted-foreground">{diff.changes.join(', ')}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <ol className="space-y-2">
        {versions.map((version) => (
          <li key={version.id} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tabular-nums">Version {version.versionNumber}</span>
              {version.isLive ? <Badge variant="success">Live</Badge> : null}
              {version.isPublished && !version.isLive ? (
                <Badge variant="neutral">Published earlier</Badge>
              ) : null}
              {!version.isPublished ? <Badge variant="outline">Snapshot</Badge> : null}
            </div>
            {version.label ? <p className="mt-1 text-sm">{version.label}</p> : null}
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDate(version.createdAt, 'en', 'datetime')} · {version.author ?? 'System'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button asChild variant="outline" size="sm">
                <a href={`${previewPath}?version=${version.id}`} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden="true" />
                  View
                </a>
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={busy === version.id}
                onClick={() => void compare(version)}
              >
                <GitCompare aria-hidden="true" />
                Compare
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => void restore(version)}
              >
                <RotateCcw aria-hidden="true" />
                Restore
              </Button>
              <Button variant="ghost" size="sm" onClick={() => rename(version)}>
                <Pencil aria-hidden="true" />
                Label
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
