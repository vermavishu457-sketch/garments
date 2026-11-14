'use client';

import { Bell, CheckCheck, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/controls';
import { toast } from '@/components/ui/toaster';
import {
  loadStaffNotifications,
  markNotificationsRead,
  type StaffNotification,
} from '@/lib/admin/dashboard-actions';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/client';
import { cn, formatDate } from '@/lib/utils';
import type { Tables } from '@/types/database';

/**
 * Staff notification bell: unread badge, dropdown feed, toast + short chime on
 * new enquiries / quotes / orders (Supabase Realtime on `notifications`,
 * audience = staff; RLS lets staff read them).
 *
 * Realtime is an enhancement, not a dependency: the feed is loaded through a
 * server action and re-polled every two minutes, so the bell keeps working when
 * the websocket (or Supabase itself) is unreachable.
 */

const POLL_MS = 120_000;
const MAX_ITEMS = 40;

/* ---- mute preference (localStorage, shared across tabs) ----------------------- */
const MUTE_KEY = 'admin:notifications:muted';
const muteListeners = new Set<() => void>();
function subscribeMute(listener: () => void): () => void {
  muteListeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    muteListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false; // storage blocked (private mode) → sound stays on for this tab
  }
}
function writeMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore: the preference just does not persist
  }
  muteListeners.forEach((listener) => listener());
}

/* ---- chime (WebAudio, no audio asset) ------------------------------------------ */
let audioContext: AudioContext | null = null;

/** Browsers only allow audio after a user gesture, so the context is created on the first click / key press. */
function unlockAudio(): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioContext ??= new Ctor();
    if (audioContext.state === 'suspended') void audioContext.resume().catch(() => undefined);
  } catch {
    audioContext = null;
  }
}

function playChime(): void {
  const ctx = audioContext;
  // no gesture yet (or audio unsupported): stay silent, the toast and badge still show
  if (!ctx || ctx.state !== 'running') return;
  try {
    const start = ctx.currentTime;
    [880, 1174.66].forEach((frequency, index) => {
      const at = start + index * 0.13;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.24);
    });
  } catch {
    // never let a sound failure break the bell
  }
}

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return formatDate(iso, 'en', 'medium');
}

const typePrefix = (type: string): string => type.split(/[._:]/)[0] ?? type;

export function NotificationBell({ userId }: { userId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<StaffNotification[]>([]);
  const [open, setOpen] = useState(false);
  const muted = useSyncExternalStore(subscribeMute, readMuted, () => false);
  const hiddenTypes = useRef<string[]>([]);
  const seen = useRef(new Set<string>());
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const unread = items.filter((item) => !item.read).length;

  // Feed: initial load + polling fallback + realtime inserts.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;

    const refresh = async () => {
      try {
        const result = await loadStaffNotifications();
        if (cancelled || !result.ok) return;
        hiddenTypes.current = result.data.hiddenTypes;
        result.data.items.forEach((item) => seen.current.add(item.id));
        setItems(result.data.items);
      } catch {
        // offline / server unreachable: keep what we have
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);

    const onInsert = (row: Tables<'notifications'>) => {
      if (row.audience !== 'staff' || hiddenTypes.current.includes(typePrefix(row.type))) return;
      // realtime can redeliver and the poll may already have fetched the row: announce each id once
      if (seen.current.has(row.id)) return;
      seen.current.add(row.id);
      const next: StaffNotification = {
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        href: row.href,
        created_at: row.created_at,
        read: false,
      };
      setItems((current) =>
        current.some((item) => item.id === row.id) ? current : [next, ...current].slice(0, MAX_ITEMS),
      );
      const href = row.href;
      toast(row.title, {
        description: row.body ?? undefined,
        action: href ? { label: 'Open', onClick: () => router.push(href) } : undefined,
      });
      if (!mutedRef.current) playChime();
    };

    let unsubscribe: (() => void) | undefined;
    try {
      const supabase = createClient();
      const channel = supabase
        .channel(`staff-notifications:${userId}`)
        .on<Tables<'notifications'>>(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'audience=eq.staff' },
          (payload) => onInsert(payload.new),
        )
        .subscribe();
      unsubscribe = () => void supabase.removeChannel(channel);
    } catch (error) {
      console.warn('[notifications] realtime unavailable, falling back to polling', error);
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unsubscribe?.();
    };
  }, [userId, router]);

  // Unlock WebAudio on the first user gesture anywhere in the admin.
  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      if (audioContext?.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // "(3) Orders · Admin" in the tab title. Next.js rewrites <title> on navigation, so re-apply on change.
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(/^\(\d+\+?\)\s/, '');
      const next = unread > 0 ? `(${unread > 99 ? '99+' : unread}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [unread]);

  const markRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    // optimistic: read state is private to this user and trivially re-synced by the next poll
    setItems((current) => current.map((item) => (ids.includes(item.id) ? { ...item, read: true } : item)));
    markNotificationsRead(ids).catch(() => undefined);
  }, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell className="size-[1.125rem]" aria-hidden="true" />
          {unread > 0 ? (
            <span
              className="absolute -right-0.5 -top-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-brand px-1 text-[0.625rem] font-bold leading-none text-brand-foreground"
              aria-hidden="true"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-1.5rem)] p-0">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <p className="text-sm font-semibold">Notifications</p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                writeMuted(!muted);
                // confirm the choice audibly when sound is switched back on
                if (muted) window.setTimeout(playChime, 60);
              }}
              className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              aria-pressed={!muted}
              aria-label={muted ? 'Turn notification sound on' : 'Mute notification sound'}
              title={muted ? 'Sound is off' : 'Sound is on'}
            >
              {muted ? (
                <VolumeX className="size-4" aria-hidden="true" />
              ) : (
                <Volume2 className="size-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              disabled={unread === 0}
              onClick={() => markRead(items.filter((item) => !item.read).map((item) => item.id))}
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:bg-foreground/5 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              Mark all read
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            No notifications yet. New enquiries, quotes and orders appear here.
          </p>
        ) : (
          <ul className="max-h-[min(26rem,70dvh)] divide-y divide-border overflow-y-auto" data-lenis-prevent>
            {items.map((item) => {
              const body = (
                <>
                  <span
                    className={cn(
                      'mt-1.5 size-2 shrink-0 rounded-full',
                      item.read ? 'bg-transparent' : 'bg-brand',
                    )}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-sm', item.read ? 'font-medium' : 'font-semibold')}>
                      {item.title}
                      {item.read ? null : <span className="sr-only"> (unread)</span>}
                    </span>
                    {item.body ? (
                      <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                        {item.body}
                      </span>
                    ) : null}
                    <span className="mt-1 block text-[0.6875rem] text-muted-foreground">
                      {timeAgo(item.created_at)}
                    </span>
                  </span>
                </>
              );
              const rowClass = 'flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-foreground/[0.04]';
              return (
                <li key={item.id}>
                  {item.href ? (
                    <Link
                      href={item.href}
                      className={rowClass}
                      onClick={() => {
                        markRead([item.id]);
                        setOpen(false);
                      }}
                    >
                      {body}
                    </Link>
                  ) : (
                    <button type="button" className={rowClass} onClick={() => markRead([item.id])}>
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
