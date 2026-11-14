'use client';

import { useId, useMemo } from 'react';
import { Switch } from '@/components/ui/controls';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MAX_ANIMATION_DELAY, type BlockSettingsPatch } from '@/lib/pagebuilder/history';
import { getBlockDefinition } from '@/lib/pagebuilder/registry';
import {
  ALIGNMENTS,
  ANIMATION_LABELS,
  BACKGROUNDS,
  HEAVY_ANIMATIONS,
  SPACINGS,
  type AnimationPreset,
  type BlockAlign,
  type BlockBackground,
  type BlockInstance,
  type BlockSpacing,
} from '@/lib/pagebuilder/types';
import type { BlockIssue } from '@/lib/pagebuilder/validation';
import { CustomBlockEditor, hasCustomBlockEditor } from './custom-editors';
import { FieldEnvProvider, FieldList } from './fields/FieldRenderer';

const BACKGROUND_LABELS: Record<BlockBackground, string> = {
  default: 'Page background',
  tint: 'Soft tint',
  card: 'White card',
  ink: 'Dark (ink)',
  brand: 'Brand colour',
  weave: 'Tint with weave texture',
};
const SPACING_LABELS: Record<BlockSpacing, string> = {
  none: 'None',
  sm: 'Small',
  md: 'Medium',
  lg: 'Large',
};
const ALIGN_LABELS: Record<BlockAlign, string> = { left: 'Left', center: 'Centre' };
const SELECT = 'h-9';

/**
 * Right-hand panel: the selected block's content form (generated from its
 * definition, or its custom editor) and the shared per-block design settings.
 * Props are validated with the block's Zod schema on every change; messages
 * are shown next to the field they belong to.
 */
export function PropertiesPanel({
  block,
  isFirst,
  issues,
  isAdmin,
  externalRev,
  onProps,
  onBlock,
}: {
  block: BlockInstance | null;
  /** first visible block on the page (holds the LCP element) */
  isFirst: boolean;
  issues: BlockIssue[];
  isAdmin: boolean;
  externalRev: number;
  onProps: (props: Record<string, unknown>, coalesce?: string) => void;
  onBlock: (patch: BlockSettingsPatch, coalesce?: string) => void;
}) {
  const uid = useId();
  const definition = block ? getBlockDefinition(block.type) : undefined;

  // Show the schema's defaults for props the block does not store yet; whatever is stored wins.
  const values = useMemo<Record<string, unknown>>(() => {
    if (!block || !definition) return {};
    const parsed = definition.schema.safeParse(block.props);
    return { ...(parsed.success ? (parsed.data as Record<string, unknown>) : {}), ...block.props };
  }, [block, definition]);

  const issueMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const issue of issues) map[issue.path] ??= issue.message;
    return map;
  }, [issues]);

  if (!block) {
    return (
      <div className="p-6 text-center text-sm text-muted-foreground">
        <p className="font-medium text-foreground">No section selected</p>
        <p className="mt-1">Click a section in the list or in the preview to edit it.</p>
      </div>
    );
  }
  if (!definition) {
    return (
      <div className="p-4">
        <Alert tone="danger" title={`Unknown block type “${block.type}”`}>
          This section cannot be edited or shown on the site. Delete it from the section list.
        </Alert>
      </div>
    );
  }

  const fieldNames = new Set(definition.fields.map((field) => field.name));
  const general = issues.filter(
    (i) => !i.path.startsWith('@') && !fieldNames.has(i.path.split('.')[0] ?? ''),
  );
  const locked = Boolean(definition.adminOnly) && !isAdmin;
  const custom = hasCustomBlockEditor(block.type);
  const animations: AnimationPreset[] = [...new Set<AnimationPreset>(['none', ...definition.animations])];
  if (!animations.includes(block.animation)) animations.push(block.animation);
  const contentIssues = issues.filter((i) => !i.path.startsWith('@')).length;
  const designIssues = issues.length - contentIssues;

  return (
    <div className="p-4">
      <div className="mb-3">
        <h2 className="font-sans text-base font-semibold tracking-normal">{definition.label}</h2>
        <p className="text-xs text-muted-foreground">{definition.description}</p>
      </div>
      {/* keyed by block so tab + open list items reset when another section is selected */}
      <Tabs key={block.id} defaultValue="content">
        <TabsList className="w-full">
          <TabsTrigger value="content" className="min-h-9 flex-1">
            Content{contentIssues ? <IssueCount count={contentIssues} /> : null}
          </TabsTrigger>
          <TabsTrigger value="design" className="min-h-9 flex-1">
            Design{designIssues ? <IssueCount count={designIssues} /> : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="content" className="mt-4">
          {locked ? (
            <Alert tone="warning" className="mb-4">
              Only admins can edit “{definition.label}” sections.
            </Alert>
          ) : null}
          {general.length ? (
            <Alert tone="danger" role="alert" className="mb-4">
              <ul className="list-disc pl-4">
                {general.map((issue, i) => (
                  <li key={i}>
                    {issue.path ? `${issue.path}: ` : ''}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <fieldset disabled={locked} className="min-w-0 disabled:opacity-60">
            <FieldEnvProvider value={{ isAdmin, externalRev }}>
              {custom ? (
                <CustomBlockEditor
                  block={block}
                  values={values}
                  onChange={onProps}
                  issues={issues}
                  isAdmin={isAdmin}
                />
              ) : definition.fields.length ? (
                <FieldList
                  fields={definition.fields}
                  values={values}
                  path=""
                  issues={issueMap}
                  onChange={(name, value, coalesce) =>
                    onProps(
                      { ...block.props, [name]: value },
                      coalesce ? `${block.id}:${coalesce}` : undefined,
                    )
                  }
                />
              ) : (
                <p className="text-sm text-muted-foreground">This section has no content settings.</p>
              )}
            </FieldEnvProvider>
          </fieldset>
        </TabsContent>

        <TabsContent value="design" className="mt-4 space-y-4">
          <Field
            id={`${uid}-animation`}
            label="Animation (desktop only)"
            error={issueMap['@animation']}
            hint={
              isFirst
                ? 'First section: entry animations are skipped so the main image / headline is never delayed.'
                : HEAVY_ANIMATIONS.includes(block.animation)
                  ? 'Heavy effect – use on a few sections only.'
                  : 'Phones always get the light, CSS-only version.'
            }
          >
            <NativeSelect
              id={`${uid}-animation`}
              className={SELECT}
              value={block.animation}
              onChange={(e) => onBlock({ animation: e.target.value as AnimationPreset })}
            >
              {animations.map((preset) => (
                <option key={preset} value={preset}>
                  {ANIMATION_LABELS[preset]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {block.animation !== 'none' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field id={`${uid}-speed`} label="Speed">
                <NativeSelect
                  id={`${uid}-speed`}
                  className={SELECT}
                  value={block.animationSpeed}
                  onChange={(e) =>
                    onBlock({ animationSpeed: e.target.value as BlockInstance['animationSpeed'] })
                  }
                >
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                </NativeSelect>
              </Field>
              <Field
                id={`${uid}-delay`}
                label={`Delay: ${block.animationDelay.toFixed(2)} s`}
                error={issueMap['@delay']}
              >
                <input
                  id={`${uid}-delay`}
                  type="range"
                  min={0}
                  max={MAX_ANIMATION_DELAY}
                  step={0.05}
                  value={block.animationDelay}
                  className="h-9 w-full accent-ink"
                  aria-valuetext={`${block.animationDelay.toFixed(2)} seconds`}
                  onChange={(e) => onBlock({ animationDelay: Number(e.target.value) }, `${block.id}:@delay`)}
                />
              </Field>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Field id={`${uid}-spacing`} label="Spacing">
              <NativeSelect
                id={`${uid}-spacing`}
                className={SELECT}
                value={block.style.spacing}
                onChange={(e) =>
                  onBlock({ style: { ...block.style, spacing: e.target.value as BlockSpacing } })
                }
              >
                {SPACINGS.map((spacing) => (
                  <option key={spacing} value={spacing}>
                    {SPACING_LABELS[spacing]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}-align`} label="Alignment">
              <NativeSelect
                id={`${uid}-align`}
                className={SELECT}
                value={block.style.align}
                onChange={(e) => onBlock({ style: { ...block.style, align: e.target.value as BlockAlign } })}
              >
                {ALIGNMENTS.map((align) => (
                  <option key={align} value={align}>
                    {ALIGN_LABELS[align]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field id={`${uid}-background`} label="Background">
            <NativeSelect
              id={`${uid}-background`}
              className={SELECT}
              value={block.style.background}
              onChange={(e) =>
                onBlock({ style: { ...block.style, background: e.target.value as BlockBackground } })
              }
            >
              {BACKGROUNDS.map((background) => (
                <option key={background} value={background}>
                  {BACKGROUND_LABELS[background]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            id={`${uid}-anchor`}
            label="Anchor id"
            hint={
              block.style.anchor
                ? `Link to this section with #${block.style.anchor}`
                : 'Optional. Lets buttons jump to this section, e.g. “quote” → #quote.'
            }
          >
            <Input
              id={`${uid}-anchor`}
              className={SELECT}
              value={block.style.anchor}
              placeholder="quote"
              onChange={(e) =>
                onBlock(
                  {
                    style: {
                      ...block.style,
                      anchor: e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]+/g, '-')
                        .slice(0, 40),
                    },
                  },
                  `${block.id}:@anchor`,
                )
              }
            />
          </Field>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Show on</legend>
            {(['desktop', 'mobile'] as const).map((device) => (
              <div key={device} className="flex items-center justify-between gap-3">
                <label htmlFor={`${uid}-${device}`} className="text-sm capitalize">
                  {device}
                </label>
                <Switch
                  id={`${uid}-${device}`}
                  checked={block.visibility[device]}
                  onCheckedChange={(checked) =>
                    onBlock({ visibility: { ...block.visibility, [device]: checked } })
                  }
                />
              </div>
            ))}
          </fieldset>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function IssueCount({ count }: { count: number }) {
  return (
    <span className="rounded-full bg-destructive px-1.5 text-[0.6875rem] font-bold leading-5 text-destructive-foreground">
      {count}
      <span className="sr-only"> problems</span>
    </span>
  );
}
