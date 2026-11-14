import { getImageProps } from 'next/image';
import { getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion';
import { JsonLd } from '@/components/seo/JsonLd';
import { videoJsonLd } from '@/lib/seo/jsonld';
import { truncate } from '@/lib/utils';
import { SectionHeading } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import type { VideoProps } from './schema';
import { VideoFacade, type VideoTrack } from './VideoFacade';
import { youtubeEmbedUrl, youtubeId, youtubeThumbUrl, youtubeWatchUrl } from './youtube';

/**
 * Optimised (AVIF/WebP, 1280px) poster URL for the <video poster> attribute, which cannot
 * take a srcset. SVGs and anything the image optimiser refuses are used as-is.
 */
function posterSrc(url: string): string {
  if (!url || url.endsWith('.svg')) return url;
  try {
    // width 640 → the 2x candidate (1280px) is returned as `src`
    return getImageProps({ src: url, alt: '', width: 640, height: 360, quality: 75 }).props.src;
  } catch {
    return url;
  }
}

/**
 * VIDEO — one tree; nothing heavy is requested before the visitor asks for it.
 *  · uploaded file  → native <video controls preload="none" poster> with en/hi caption
 *                     tracks: zero JavaScript, zero video bytes until play
 *  · YouTube        → poster + play link; the youtube-nocookie iframe is created only
 *                     after the click (tiny client component, VideoFacade)
 *  · desktopOnly    → phones get the poster and the transcript, no player at all
 * The transcript is always in the HTML (<details>) for buyers on mute and for crawlers.
 * The section is hidden until a video URL exists (an empty player is a dead element).
 */
export async function Video({ block, props, ctx }: BlockProps<VideoProps>) {
  const id = props.source === 'youtube' ? youtubeId(props.url) : null;
  const hasVideo = props.source === 'youtube' ? Boolean(id) : Boolean(props.url);
  if (!hasVideo) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">
        Video: hidden on the live site until you add{' '}
        {props.source === 'youtube' ? 'a valid YouTube link' : 'a video file'}.
      </div>
    ) : null;
  }

  const t = await getTranslations('forms.blocks.video');
  const off = ctx.isFirst || block.animation === 'none';
  const name = props.title || ctx.settings.brand.name;
  const tracks: VideoTrack[] = [
    props.captionsEn
      ? {
          src: props.captionsEn,
          srcLang: 'en' as const,
          label: t('captionsEn'),
          isDefault: ctx.locale === 'en',
        }
      : null,
    props.captionsHi
      ? {
          src: props.captionsHi,
          srcLang: 'hi' as const,
          label: t('captionsHi'),
          isDefault: ctx.locale === 'hi',
        }
      : null,
  ].filter((track): track is VideoTrack => track !== null);
  const playLabel = props.title ? t('playNamed', { title: props.title }) : t('play');
  const poster = props.poster.url ? (
    <SiteImage image={props.poster} sizes="(min-width: 1280px) 1100px, 92vw" priority={ctx.isFirst} />
  ) : id ? (
    // No poster uploaded: YouTube's own thumbnail (plain <img>, lazy; i.ytimg.com is allowed by the CSP).
    // eslint-disable-next-line @next/next/no-img-element -- remote thumbnail, not in next/image remotePatterns
    <img
      src={youtubeThumbUrl(id)}
      alt=""
      loading={ctx.isFirst ? 'eager' : 'lazy'}
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover"
    />
  ) : null;

  const nativePlayer = props.source === 'file' && !props.desktopOnly;

  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.intro}
        align={block.style.align}
        as={ctx.isFirst ? 'h1' : 'h2'}
        animate={!ctx.isFirst}
        className="mb-8 lg:mb-12"
      />
      <Reveal disabled={off} speed={block.animationSpeed} delay={block.animationDelay}>
        <div className="relative mx-auto aspect-video max-w-[1100px] overflow-hidden rounded-xl bg-ink-950 shadow-lift">
          {nativePlayer ? (
            <video
              controls
              preload="none"
              playsInline
              poster={posterSrc(props.poster.url) || undefined}
              crossOrigin={tracks.length > 0 ? 'anonymous' : undefined}
              aria-label={name}
              className="absolute inset-0 h-full w-full"
            >
              <source src={props.url} />
              {tracks.map((track) => (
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
          ) : (
            <>
              {poster}
              <VideoFacade
                player={
                  id
                    ? { kind: 'youtube', embedUrl: youtubeEmbedUrl(id) }
                    : { kind: 'file', src: props.url, tracks }
                }
                fallbackHref={id ? youtubeWatchUrl(id) : props.url}
                label={playLabel}
                title={name}
                desktopOnly={props.desktopOnly}
              />
            </>
          )}
        </div>
        {props.transcript ? (
          <details
            className="group mx-auto mt-5 max-w-[1100px] border-b border-border"
            open={props.desktopOnly}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span
                className="inline-block text-brand-strong transition-transform duration-200 group-open:rotate-90 [.section-ink_&]:text-brand"
                aria-hidden="true"
              >
                ›
              </span>
              {t('transcript')}
            </summary>
            <p className="max-w-3xl whitespace-pre-line pb-6 leading-relaxed text-muted-foreground">
              {props.transcript}
            </p>
          </details>
        ) : null}
      </Reveal>
      {props.poster.url ? (
        <JsonLd
          data={videoJsonLd({
            name,
            description: truncate(props.intro || props.transcript || name, 300),
            thumbnailUrl: props.poster.url,
            // The real upload date is not a block field and inventing one would be a false claim;
            // the builder drops empty values, so the property is simply omitted.
            uploadDate: '',
            contentUrl: id ? undefined : props.url,
            embedUrl: id ? youtubeEmbedUrl(id) : undefined,
          })}
        />
      ) : null}
    </div>
  );
}
