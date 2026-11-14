'use client';

import { Bell, CheckCheck, Settings } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/controls';
import { isSupabaseConfigured } from '@/lib/env';
import { Link } from '@/lib/i18n/navigation';
import { getMyNotifications, type BellNotification } from '@/lib/notifications/actions';
import { createClient } from '@/lib/supabase/client';
import { cn, formatDate } from '@/lib/utils';
import { notificationCopy } from './copy';

const MAX_ITEMS = 20;

/** "5 min ago" / "3 hr ago" / "2 days ago", then a plain date. Intl only — no date library. */
function timeAgo(iso: string, locale: 'en' | 'hi', justNow: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(seconds) || seconds < 60) return justNow;
  const relative = new Intl.RelativeTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', { style: 'short' });
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3600), 'hour');
  if (seconds < 7 * 86_400) return relative.format(-Math.floor(seconds / 86_400), 'day');
  return formatDate(iso, locale, 'medium');
}

/**
 * In-app notification bell for signed-in customers.
 *  - first paint: a quiet bell (no data needed, no layout shift);
 *  - after mount: the latest notifications come from a server action (runs as the user, RLS);
 *  - live: Supabase Realtime pushes INSERTs on the user's own `notifications` rows;
 *  - read state: `read_at` is updated through the browser client (RLS: own rows only).
 * Every Supabase call is best-effort: if it is unreachable the bell just stays empty.
 */
export function CustomerNotificationBell({ userId, locale }: { userId: string; locale: 'en' | 'hi' }) {
  const t = notificationCopy[locale].bell;
  const [items, setItems] = useState<BellNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !userId) return;
    let alive = true;
    getMyNotifications()
      .then((feed) => {
        if (!alive) return;
        setItems(feed.items);
        setUnread(feed.unread);
      })
      .catch(() => undefined);

    let cleanup = () => {};
    try {
      const supabase = createClient();
      const channel = supabase
        .channel(`customer-notifications:${userId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload) => {
            const row = payload.new as BellNotification & { audience?: string };
            if (!alive || row.audience === 'staff') return;
            setItems((previous) =>
              [row, ...previous.filter((item) => item.id !== row.id)].slice(0, MAX_ITEMS),
            );
            setUnread((count) => count + 1);
          },
        )
        .subscribe();
      cleanup = () => {
        void supabase.removeChannel(channel);
      };
    } catch {
      // Realtime is a nicety; the list still loads on the next visit.
    }
    return () => {
      alive = false;
      cleanup();
    };
  }, [userId]);

  const markRead = useCallback(
    (id: string) => {
      const target = items.find((item) => item.id === id);
      if (!target || target.read_at) return;
      const readAt = new Date().toISOString();
      // optimistic: the dot and the badge update immediately, the write follows
      setItems((previous) => previous.map((item) => (item.id === id ? { ...item, read_at: readAt } : item)));
      setUnread((count) => Math.max(count - 1, 0));
      try {
        void createClient()
          .from('notifications')
          .update({ read_at: readAt })
          .eq('id', id)
          .eq('user_id', userId)
          .then(() => undefined);
      } catch {
        // ignore – it will show as unread again on the next load
      }
    },
    [items, userId],
  );

  const markAllRead = useCallback(() => {
    const readAt = new Date().toISOString();
    setItems((previous) => previous.map((item) => (item.read_at ? item : { ...item, read_at: readAt })));
    setUnread(0);
    try {
      void createClient()
        .from('notifications')
        .update({ read_at: readAt })
        .eq('user_id', userId)
        .eq('audience', 'user')
        .is('read_at', null)
        .then(() => undefined);
    } catch {
      // ignore
    }
  }, [userId]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
          aria-label={unread > 0 ? t.unread(unread) : t.label}
          title={t.label}
        >
          <Bell className="size-5" aria-hidden="true" />
          {unread > 0 ? (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 grid min-w-[1.125rem] place-items-center rounded-full bg-brand px-1 text-[0.625rem] font-bold leading-[1.125rem] text-brand-foreground"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={t.label} className="w-[min(23rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <p className="text-sm font-semibold">{t.label}</p>
          {unread > 0 ? (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-brand-strong hover:bg-foreground/5"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              {t.markAll}
            </button>
          ) : null}
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-medium">{t.empty}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t.emptyHint}</p>
          </div>
        ) : (
          <ul className="max-h-[min(24rem,60vh)] divide-y divide-border overflow-y-auto overscroll-contain">
            {items.map((item) => {
              const isUnread = !item.read_at;
              const content = (
                <>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1.5 size-2 shrink-0 rounded-full',
                      isUnread ? 'bg-brand' : 'bg-transparent',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn('block text-sm leading-snug', isUnread ? 'font-semibold' : 'font-medium')}
                    >
                      {item.title}
                      {isUnread ? <span className="sr-only"> ({t.newBadge})</span> : null}
                    </span>
                    {item.body ? (
                      <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                        {item.body}
                      </span>
                    ) : null}
                    <span className="mt-1 block text-[0.6875rem] text-muted-foreground">
                      {timeAgo(item.created_at, locale, t.justNow)}
                    </span>
                  </span>
                </>
              );
              const rowClass =
                'flex w-full min-h-11 items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none';
              return (
                <li key={item.id}>
                  {/* only same-site paths are ever linked */}
                  {item.href && item.href.startsWith('/') && !item.href.startsWith('//') ? (
                    <Link
                      href={item.href}
                      className={rowClass}
                      onClick={() => {
                        markRead(item.id);
                        setOpen(false);
                      }}
                    >
                      {content}
                    </Link>
                  ) : (
                    <button type="button" className={rowClass} onClick={() => markRead(item.id)}>
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="border-t border-border px-2 py-1.5">
          <Link
            href="/account/notifications"
            onClick={() => setOpen(false)}
            className="flex min-h-10 items-center gap-2 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
          >
            <Settings className="size-3.5" aria-hidden="true" />
            {t.settings}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
