/** Extract the 11-character video id from any common YouTube URL (or a bare id). */
export function youtubeId(input: string): string | null {
  const value = input.trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return pickId(url.pathname.slice(1));
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const fromQuery = url.searchParams.get('v');
      if (fromQuery) return pickId(fromQuery);
      const match = /^\/(?:embed|shorts|live|v)\/([\w-]{11})/.exec(url.pathname);
      return match ? match[1]! : null;
    }
  } catch {
    // not a URL
  }
  return null;
}

function pickId(candidate: string): string | null {
  const id = candidate.split(/[/?&]/)[0] ?? '';
  return /^[\w-]{11}$/.test(id) ? id : null;
}

/** Privacy-enhanced embed (no cookies until the visitor presses play). */
export const youtubeEmbedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;
export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeThumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
