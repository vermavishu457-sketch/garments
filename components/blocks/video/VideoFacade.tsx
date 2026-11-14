'use client';

import { Play } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';

export type VideoTrack = { src: string; srcLang: 'en' | 'hi'; label: string; isDefault: boolean };

type Player = { kind: 'youtube'; embedUrl: string } | { kind: 'file'; src: string; tracks: VideoTrack[] };

/**
 * Click-to-load player. Until the visitor presses play this is just a link on top
 * of the server-rendered poster: no iframe, no third-party request, no video bytes.
 * Without JavaScript the link still works (opens the video / YouTube page).
 */
export function VideoFacade({
  player,
  fallbackHref,
  label,
  title,
  desktopOnly,
}: {
  player: Player;
  /** where the play link goes when JavaScript has not loaded */
  fallbackHref: string;
  label: string;
  title: string;
  desktopOnly: boolean;
}) {
  const [playing, setPlaying] = useState(false);

  function play(event: MouseEvent<HTMLAnchorElement>) {
    // let modified clicks (new tab) behave like a normal link
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    setPlaying(true);
  }

  if (playing) {
    return player.kind === 'youtube' ? (
      <iframe
        src={`${player.embedUrl}?autoplay=1&rel=0&playsinline=1`}
        title={title}
        allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="absolute inset-0 h-full w-full border-0"
      />
    ) : (
      <video
        src={player.src}
        controls
        autoPlay
        playsInline
        crossOrigin={player.tracks.length > 0 ? 'anonymous' : undefined}
        className="absolute inset-0 h-full w-full bg-ink-950"
      >
        {player.tracks.map((track) => (
          <track
            key={track.srcLang}
            kind="captions"
            src={track.src}
            srcLang={track.srcLang}
            label={track.label}
            default={track.isDefault}
          />
        ))}
      </video>
    );
  }

  return (
    <a
      href={fallbackHref}
      target="_blank"
      rel="noopener noreferrer"
      onClick={play}
      aria-label={label}
      data-cursor="Play"
      className={cn(
        'group absolute inset-0 place-items-center bg-ink-950/25 transition-colors duration-300 hover:bg-ink-950/10',
        desktopOnly ? 'hidden lg:grid' : 'grid',
      )}
    >
      <span className="grid size-16 place-items-center rounded-full bg-brand text-brand-foreground shadow-lift transition-transform duration-300 ease-out-quart group-hover:scale-110 lg:size-20">
        <Play className="size-6 translate-x-0.5 fill-current lg:size-7" aria-hidden="true" />
      </span>
    </a>
  );
}
