import sanitizeHtml from 'sanitize-html';

/** Rich text from the admin editors (product descriptions, rich-text blocks, blog). */
export function sanitizeRichText(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html, {
    allowedTags: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'a',
      'ul',
      'ol',
      'li',
      'h2',
      'h3',
      'h4',
      'blockquote',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'hr',
      'span',
      'sup',
      'sub',
      'code',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      th: ['colspan', 'rowspan', 'scope'],
      td: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    transformTags: {
      a: (tagName, attribs) => {
        const external = /^https?:/i.test(attribs.href ?? '');
        return {
          tagName,
          attribs: {
            ...attribs,
            ...(external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {}),
          },
        };
      },
    },
  });
}

/**
 * "Custom HTML" block (admin-only). Layout/embed markup is allowed, but never
 * scripts, event handlers, forms or javascript: URLs. iframes only from an allow-list.
 */
export function sanitizeCustomHtml(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      'img',
      'figure',
      'figcaption',
      'iframe',
      'section',
      'article',
      'header',
      'footer',
      'details',
      'summary',
      'h1',
      'h2',
      'video',
      'source',
      'picture',
    ]),
    allowedAttributes: {
      '*': ['class', 'id', 'style', 'title', 'aria-label', 'aria-hidden', 'role'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding'],
      iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'loading', 'title', 'referrerpolicy'],
      video: ['src', 'poster', 'controls', 'muted', 'loop', 'playsinline', 'preload', 'width', 'height'],
      source: ['src', 'srcset', 'type', 'media'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedIframeHostnames: [
      'www.youtube.com',
      'www.youtube-nocookie.com',
      'www.google.com',
      'player.vimeo.com',
    ],
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(/, /^[a-z]+$/i],
        'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgb\(/, /^[a-z]+$/i],
        'text-align': [/^(left|right|center|justify)$/],
        'font-size': [/^\d+(\.\d+)?(px|rem|em|%)$/],
        'font-weight': [/^(\d{3}|bold|normal)$/],
        margin: [/^[\d\s.a-z%-]+$/i],
        padding: [/^[\d\s.a-z%-]+$/i],
        'max-width': [/^\d+(\.\d+)?(px|rem|em|%|ch)$/],
        width: [/^\d+(\.\d+)?(px|rem|em|%)$/],
        height: [/^\d+(\.\d+)?(px|rem|em|%)$/],
        'border-radius': [/^\d+(\.\d+)?(px|rem|%)$/],
        display: [/^(block|inline|inline-block|flex|grid|none)$/],
        gap: [/^\d+(\.\d+)?(px|rem)$/],
      },
    },
  });
}

/** Plain text only (names, messages from public forms). */
export function sanitizePlainText(value: string | null | undefined, maxLength = 5000): string {
  // sanitize-html strips every tag but returns HTML-escaped text. The result is stored as
  // PLAIN text (React escapes it again on output), so decode the entities back.
  return sanitizeHtml(value ?? '', { allowedTags: [], allowedAttributes: {} })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLength);
}
