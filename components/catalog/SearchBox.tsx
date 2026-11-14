'use client';

import { Search } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SearchSuggestion } from '@/lib/data/catalog';
import { Link, useRouter } from '@/lib/i18n/navigation';
import { cn, formatINR } from '@/lib/utils';

export type SearchBoxLabels = {
  label: string;
  placeholder: string;
  submit: string;
  noResults: string;
  /** contains the literal token {q} */
  viewAll: string;
  suggestions: string;
};

/**
 * Catalog search with instant suggestions (WAI-ARIA combobox + listbox).
 * It is a plain GET form first: without JavaScript, or on Enter with nothing
 * highlighted, it submits to /products?q=… which is fully server-rendered.
 * Suggestions come from /api/search (debounced, previous request aborted).
 */
export function SearchBox({
  action,
  locale,
  defaultValue = '',
  autoFocus = false,
  labels,
  className,
}: {
  /** locale-prefixed path of the catalog, e.g. "/hi/products" */
  action: string;
  locale: string;
  defaultValue?: string;
  autoFocus?: boolean;
  labels: SearchBoxLabels;
  className?: string;
}) {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const [query, setQuery] = useState(defaultValue);
  const [items, setItems] = useState<SearchSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
    return () => {
      window.clearTimeout(timer.current);
      request.current?.abort();
    };
  }, [autoFocus]);

  const term = query.trim();
  // options = suggestions + a final "view all results" row
  const optionCount = items.length + 1;
  const showList = open && term.length >= 2;
  const allHref = `/products?q=${encodeURIComponent(term)}`;

  function onChange(value: string) {
    setQuery(value);
    setActive(-1);
    window.clearTimeout(timer.current);
    request.current?.abort();
    const q = value.trim();
    if (q.length < 2) {
      setItems([]);
      setOpen(false);
      return;
    }
    timer.current = window.setTimeout(async () => {
      const controller = new AbortController();
      request.current = controller;
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&locale=${locale}`, {
          signal: controller.signal,
        });
        const data = res.ok ? ((await res.json()) as { suggestions?: SearchSuggestion[] }) : {};
        setItems(data.suggestions ?? []);
        setOpen(true);
      } catch {
        // aborted by a newer keystroke, or offline: the form still submits normally
      }
    }, 180);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
      return;
    }
    if (!showList) {
      if (event.key === 'ArrowDown' && term.length >= 2) setOpen(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % optionCount);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i <= 0 ? optionCount - 1 : i - 1));
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      setOpen(false);
      router.push(items[active]?.href ?? allHref);
    }
  }

  const optionClass = (index: number) =>
    cn(
      'flex min-h-12 items-center gap-3 px-3 py-2 text-sm transition-colors',
      index === active ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]',
    );

  return (
    <form
      action={action}
      method="get"
      role="search"
      className={cn('relative', className)}
      onSubmit={() => setOpen(false)}
    >
      <label htmlFor={`${listId}-input`} className="sr-only">
        {labels.label}
      </label>
      <div className="flex h-12 items-center rounded-md border border-input bg-card shadow-sm transition-colors focus-within:border-foreground focus-within:ring-2 focus-within:ring-ring/30">
        <Search className="ml-3.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="search"
          name="q"
          value={query}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => items.length > 0 && setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder={labels.placeholder}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={80}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-o${active}` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground md:text-sm [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          type="submit"
          className="mr-1 h-10 rounded px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/5"
        >
          {labels.submit}
        </button>
      </div>

      <ul
        id={listId}
        role="listbox"
        aria-label={labels.suggestions}
        hidden={!showList}
        // keep focus in the input while an option is clicked, so the click is not lost to blur
        onMouseDown={(event) => event.preventDefault()}
        className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-lift"
      >
        {items.map((item, index) => (
          <li
            key={item.href}
            id={`${listId}-o${index}`}
            role="option"
            aria-selected={index === active}
            onMouseEnter={() => setActive(index)}
          >
            <Link
              href={item.href}
              tabIndex={-1}
              className={optionClass(index)}
              onClick={() => setOpen(false)}
            >
              <span className="relative block h-12 w-10 shrink-0 overflow-hidden rounded bg-paper-200">
                {item.image ? (
                  <Image
                    src={item.image}
                    alt=""
                    fill
                    sizes="40px"
                    unoptimized={item.image.endsWith('.svg')}
                    className="object-cover"
                  />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{item.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{item.category}</span>
              </span>
              {item.price !== null ? (
                <span className="shrink-0 text-sm font-semibold tabular-nums">{formatINR(item.price)}</span>
              ) : null}
            </Link>
          </li>
        ))}
        {items.length === 0 ? (
          <li role="presentation" className="px-3 py-2.5 text-sm text-muted-foreground">
            {labels.noResults}
          </li>
        ) : null}
        <li
          id={`${listId}-o${items.length}`}
          role="option"
          aria-selected={active === items.length}
          onMouseEnter={() => setActive(items.length)}
          className="border-t border-border"
        >
          <Link
            href={allHref}
            tabIndex={-1}
            className={cn(optionClass(items.length), 'font-semibold text-brand-strong')}
            onClick={() => setOpen(false)}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            {labels.viewAll.replace('{q}', term)}
          </Link>
        </li>
      </ul>
    </form>
  );
}
