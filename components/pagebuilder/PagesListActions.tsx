'use client';

import { Copy, Ellipsis, ExternalLink, FilePlus2, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { localeNames, locales, type Locale } from '@/lib/i18n/routing';
import {
  createLanguageVersion,
  createPage,
  deletePage,
  duplicatePage,
  openPageForEdit,
} from '@/lib/pagebuilder/actions';
import { PAGE_TEMPLATES } from '@/lib/pagebuilder/templates';
import { cn, slugify, type ActionResult } from '@/lib/utils';

const editorPath = (id: string) => `/admin/pages/${id}`;

/** Runs an action that returns a page id and opens that page in the editor. */
function useOpenEditor() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const open = async (action: () => Promise<ActionResult<{ id: string }>>) => {
    setPending(true);
    let result: ActionResult<{ id: string }>;
    try {
      result = await action();
    } catch {
      result = { ok: false, error: 'Something went wrong. Please try again.' };
    }
    if (result.ok) router.push(editorPath(result.data.id));
    else {
      toast.error(result.error);
      setPending(false);
    }
  };
  return { pending, open };
}

/** "Edit": existing pages link straight to the editor; a built-in page gets its row + draft first. */
export function EditPageButton({
  id,
  slug,
  locale,
  children = 'Edit',
  ...props
}: { id: string | null; slug: string; locale: Locale } & Omit<ButtonProps, 'id'>) {
  const { pending, open } = useOpenEditor();
  if (id) {
    return (
      <Button asChild variant="outline" size="sm" {...props}>
        <Link href={editorPath(id)}>{children}</Link>
      </Button>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      {...props}
      loading={pending}
      onClick={() => void open(() => openPageForEdit({ slug, locale }))}
    >
      {children}
    </Button>
  );
}

/** Create the missing language version from an existing one (which is opened for editing first if needed). */
export function CreateVersionButton({
  sourceId,
  slug,
  sourceLocale,
  targetLocale,
}: {
  sourceId: string | null;
  slug: string;
  sourceLocale: Locale;
  targetLocale: Locale;
}) {
  const { pending, open } = useOpenEditor();
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={pending}
      onClick={() =>
        void open(async () => {
          let id = sourceId;
          if (!id) {
            const source = await openPageForEdit({ slug, locale: sourceLocale });
            if (!source.ok) return source;
            id = source.data.id;
          }
          return createLanguageVersion(id);
        })
      }
    >
      + {localeNames[targetLocale]} version
    </Button>
  );
}

export function PageRowMenu({
  title,
  versions,
  canDelete,
  livePath,
}: {
  title: string;
  versions: Array<{ id: string; locale: Locale }>;
  canDelete: boolean;
  livePath: string;
}) {
  const router = useRouter();
  const { open } = useOpenEditor();

  const remove = async (version: { id: string; locale: Locale }) => {
    if (
      !window.confirm(
        `Delete the ${localeNames[version.locale]} version of “${title}”? Its drafts and version history are deleted too. This cannot be undone.`,
      )
    )
      return;
    const result = await deletePage(version.id);
    if (result.ok) {
      toast.success(result.message ?? 'Page deleted');
      router.refresh();
    } else toast.error(result.error);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`More actions for ${title}`}
          className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground max-lg:size-11"
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <a href={livePath} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" />
            View live page
          </a>
        </DropdownMenuItem>
        {versions.map((version) => (
          <DropdownMenuItem
            key={`dup-${version.id}`}
            onSelect={() => void open(() => duplicatePage(version.id))}
          >
            <Copy aria-hidden="true" />
            Duplicate{versions.length > 1 ? ` (${localeNames[version.locale]})` : ''}
          </DropdownMenuItem>
        ))}
        {canDelete && versions.length ? <DropdownMenuSeparator /> : null}
        {canDelete
          ? versions.map((version) => (
              <DropdownMenuItem key={`del-${version.id}`} destructive onSelect={() => void remove(version)}>
                <Trash2 aria-hidden="true" />
                Delete{versions.length > 1 ? ` (${localeNames[version.locale]})` : ''}
              </DropdownMenuItem>
            ))
          : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "New page": pick a template, name it, choose the address and language. */
export function NewPageDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <FilePlus2 aria-hidden="true" />
          New page
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">{open ? <NewPageForm /> : null}</DialogContent>
    </Dialog>
  );
}

function NewPageForm() {
  const id = useId();
  const { pending, open } = useOpenEditor();
  const [template, setTemplate] = useState(PAGE_TEMPLATES[0]?.id ?? 'blank');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [locale, setLocale] = useState<Locale>('en');
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setErrors({});
    void open(async () => {
      const result = await createPage({ template, title, slug, locale });
      if (!result.ok) setErrors(result.fieldErrors ?? {});
      return result;
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <DialogHeader>
        <DialogTitle>New page</DialogTitle>
        <DialogDescription>
          Start from a template. The page stays a draft until you publish it from the editor.
        </DialogDescription>
      </DialogHeader>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Template</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PAGE_TEMPLATES.map((item) => (
            <label
              key={item.id}
              className={cn(
                'flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 text-sm transition-colors',
                template === item.id
                  ? 'border-ink ring-1 ring-ink'
                  : 'border-border hover:border-foreground/40',
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <input
                  type="radio"
                  name="template"
                  className="accent-ink"
                  value={item.id}
                  checked={template === item.id}
                  onChange={() => setTemplate(item.id)}
                />
                {item.label}
              </span>
              <span className="text-xs leading-snug text-muted-foreground">{item.description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${id}-title`}
          label="Page title"
          required
          error={errors.title?.[0]}
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria(`${id}-title`, errors.title?.[0])}
            name="title"
            maxLength={160}
            placeholder="e.g. Custom T-shirt manufacturer"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!slugEdited) setSlug(slugify(e.target.value));
            }}
          />
        </Field>
        <Field
          id={`${id}-slug`}
          label="Address"
          required
          error={errors.slug?.[0]}
          hint={`The page will open at /${slug || 'your-page'}`}
        >
          <Input
            {...fieldAria(`${id}-slug`, errors.slug?.[0], true)}
            name="slug"
            maxLength={120}
            value={slug}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9/-]+/g, '-'));
            }}
          />
        </Field>
        <Field id={`${id}-locale`} label="Language" hint="Add the other language later from the pages list.">
          <NativeSelect
            id={`${id}-locale`}
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
          >
            {locales.map((code) => (
              <option key={code} value={code}>
                {localeNames[code]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <DialogFooter>
        <Button type="submit" loading={pending}>
          Create and open editor
        </Button>
      </DialogFooter>
    </form>
  );
}
