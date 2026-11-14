import { describe, expect, it } from 'vitest';
import { sanitizeCustomHtml, sanitizePlainText, sanitizeRichText } from '@/lib/sanitize';

/** Nothing executable may survive, whatever the sanitiser is. */
function expectInert(html: string) {
  expect(html).not.toMatch(/<script/i);
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  expect(html).not.toMatch(/javascript:/i);
  expect(html).not.toMatch(/vbscript:/i);
  expect(html).not.toMatch(/data:text\/html/i);
  expect(html).not.toMatch(/<(object|embed|form|input|button|textarea|select|meta|link|base|style)\b/i);
}

const XSS_PAYLOADS = [
  '<script>alert(1)</script>',
  '<SCRIPT SRC=//evil.example/x.js></SCRIPT>',
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)><circle r=1 /></svg>',
  '<a href="javascript:alert(1)">click</a>',
  '<a href="JaVaScRiPt:alert(1)">click</a>',
  '<a href=" javascript:alert(1)">click</a>',
  '<a href="java\tscript:alert(1)">click</a>',
  '<a href="vbscript:msgbox(1)">click</a>',
  '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">click</a>',
  '<p onclick="steal()" onmouseover="steal()">text</p>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<object data="evil.swf"></object><embed src="evil.swf">',
  '<form action="https://evil.example"><input name="card"><button>Pay</button></form>',
  '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  '<link rel="stylesheet" href="https://evil.example/x.css">',
  '<base href="https://evil.example/">',
  '<style>body{background:url(javascript:alert(1))}</style>',
  '<div style="background:url(javascript:alert(1))">x</div>',
  '<math><mtext><script>alert(1)</script></mtext></math>',
  '<scr<script>ipt>alert(1)</scr</script>ipt>',
  '<img src="x" onerror="alert(1)" / >',
  '<details open ontoggle=alert(1)>x</details>',
  '<video src=x onerror=alert(1)></video>',
];

describe('sanitizeRichText (product descriptions, rich-text blocks, blog)', () => {
  it('returns an empty string for empty input', () => {
    expect(sanitizeRichText(null)).toBe('');
    expect(sanitizeRichText(undefined)).toBe('');
    expect(sanitizeRichText('')).toBe('');
  });

  it.each(XSS_PAYLOADS.map((p) => [p]))('neutralises %s', (payload) => {
    expectInert(sanitizeRichText(`<p>before</p>${payload}<p>after</p>`));
  });

  it('keeps the editor’s formatting', () => {
    const html =
      '<h2>Fabric</h2><p><strong>100% cotton</strong>, <em>bio-washed</em>, <u>180 GSM</u> <s>old</s></p>' +
      '<ul><li>Round neck</li><li>Ribbed cuffs</li></ul><ol><li>Cut</li></ol>' +
      '<blockquote>Made to order</blockquote><hr /><h3>Care</h3><h4>Wash</h4>' +
      '<p>H<sub>2</sub>O 30<sup>o</sup> <code>SKU-1</code><br />line</p>';
    expect(sanitizeRichText(html)).toBe(html);
  });

  it('keeps tables with their structural attributes', () => {
    const table =
      '<table><thead><tr><th scope="col" colspan="2">Size</th></tr></thead>' +
      '<tbody><tr><td rowspan="2">M</td><td>40</td></tr></tbody></table>';
    expect(sanitizeRichText(table)).toBe(table);
  });

  it('removes the tag but keeps the words of disallowed formatting', () => {
    expect(sanitizeRichText('<h1>Big title</h1><div><font color="red">red</font></div>')).toBe(
      'Big titlered',
    );
  });

  it('drops script and style content entirely', () => {
    expect(sanitizeRichText('<p>a</p><script>var secret = 1</script><style>p{color:red}</style>')).toBe(
      '<p>a</p>',
    );
  });

  it('strips class, id, style and data attributes', () => {
    expect(sanitizeRichText('<p class="x" id="y" style="position:fixed" data-motion="reveal">text</p>')).toBe(
      '<p>text</p>',
    );
  });

  it('does not allow images or iframes in rich text (media goes through the media library)', () => {
    expect(sanitizeRichText('<p>a<img src="https://x.example/a.png" alt="a" /></p>')).toBe('<p>a</p>');
    expect(sanitizeRichText('<iframe src="https://www.youtube.com/embed/x"></iframe>')).toBe('');
  });

  describe('links', () => {
    it('external links open in a new tab with a safe rel', () => {
      expect(sanitizeRichText('<a href="https://example.com/page">site</a>')).toBe(
        '<a href="https://example.com/page" target="_blank" rel="noopener noreferrer nofollow">site</a>',
      );
    });

    it('an author cannot override rel on an external link', () => {
      expect(sanitizeRichText('<a href="http://example.com" rel="opener" target="_self">x</a>')).toBe(
        '<a href="http://example.com" rel="noopener noreferrer nofollow" target="_blank">x</a>',
      );
    });

    it('internal, mailto: and tel: links are kept as written', () => {
      expect(sanitizeRichText('<a href="/bulk-order#quote">Get a quote</a>')).toBe(
        '<a href="/bulk-order#quote">Get a quote</a>',
      );
      expect(sanitizeRichText('<a href="mailto:sales@example.com">mail</a>')).toBe(
        '<a href="mailto:sales@example.com">mail</a>',
      );
      expect(sanitizeRichText('<a href="tel:+919876543210">call</a>')).toBe(
        '<a href="tel:+919876543210">call</a>',
      );
    });

    it('dangerous schemes lose their href but keep the text', () => {
      expect(sanitizeRichText('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
      expect(sanitizeRichText('<a href="data:text/html,<b>x</b>">x</a>')).toBe('<a>x</a>');
      expect(sanitizeRichText('<a href="ftp://example.com/file">x</a>')).toBe('<a>x</a>');
    });
  });

  it('is idempotent', () => {
    const dirty = '<p onclick="x()">Hi <a href="https://e.com">e</a><script>1</script></p>';
    const once = sanitizeRichText(dirty);
    expect(sanitizeRichText(once)).toBe(once);
  });

  it('escapes stray angle brackets and ampersands in text', () => {
    expect(sanitizeRichText('<p>5 < 6 & 7 > 2</p>')).toBe('<p>5 &lt; 6 &amp; 7 &gt; 2</p>');
  });
});

describe('sanitizeCustomHtml (admin-only "Custom HTML" block)', () => {
  it('returns an empty string for empty input', () => {
    expect(sanitizeCustomHtml(null)).toBe('');
    expect(sanitizeCustomHtml('')).toBe('');
  });

  it.each(XSS_PAYLOADS.map((p) => [p]))('neutralises %s', (payload) => {
    expectInert(sanitizeCustomHtml(`<section>${payload}</section>`));
  });

  it('keeps layout markup with class, id, role and aria attributes', () => {
    const html =
      '<section class="grid" id="usp" role="region" aria-label="Why us"><h1>Title</h1><h2>Sub</h2>' +
      '<figure><img src="https://cdn.example.com/a.webp" alt="Stitching line" width="800" height="600" loading="lazy" />' +
      '<figcaption>Stitching</figcaption></figure><details><summary>More</summary><p>Text</p></details></section>';
    expect(sanitizeCustomHtml(html)).toBe(html);
  });

  it('allows iframes only from the allow-listed hosts', () => {
    expect(
      sanitizeCustomHtml(
        '<iframe src="https://www.youtube-nocookie.com/embed/abc" title="Factory tour"></iframe>',
      ),
    ).toBe('<iframe src="https://www.youtube-nocookie.com/embed/abc" title="Factory tour"></iframe>');
    expect(sanitizeCustomHtml('<iframe src="https://www.google.com/maps/embed?pb=1"></iframe>')).toContain(
      'src="https://www.google.com/maps/embed?pb=1"',
    );
    // any other origin keeps the (now empty, harmless) element but loses its src
    expect(sanitizeCustomHtml('<iframe src="https://evil.example/phish"></iframe>')).toBe(
      '<iframe></iframe>',
    );
    expect(sanitizeCustomHtml('<iframe src="//evil.example/phish"></iframe>')).toBe('<iframe></iframe>');
    expect(sanitizeCustomHtml('<iframe src="https://www.youtube.com.evil.example/embed/x"></iframe>')).toBe(
      '<iframe></iframe>',
    );
  });

  it('filters inline styles through an allow-list', () => {
    expect(
      sanitizeCustomHtml(
        '<div style="color:#ff0000;text-align:center;position:fixed;z-index:9999;top:0;background-image:url(https://evil.example/t.gif)">x</div>',
      ),
    ).toBe('<div style="color:#ff0000;text-align:center">x</div>');
    expect(sanitizeCustomHtml('<p style="width:expression(alert(1));font-size:18px">x</p>')).toBe(
      '<p style="font-size:18px">x</p>',
    );
  });

  it('removes forms so a page can never collect credentials or card numbers', () => {
    const out = sanitizeCustomHtml(
      '<form action="https://evil.example" method="post"><label>Card <input name="card" /></label><button>Pay</button></form>',
    );
    expect(out).not.toMatch(/<form|<input|<button|action=/i);
  });

  it('image sources must be http(s)', () => {
    expect(sanitizeCustomHtml('<img src="javascript:alert(1)" alt="x" />')).toBe('<img alt="x" />');
    expect(sanitizeCustomHtml('<img src="https://cdn.example.com/a.png" alt="x" />')).toBe(
      '<img src="https://cdn.example.com/a.png" alt="x" />',
    );
  });

  it('is idempotent', () => {
    const dirty =
      '<section onmouseover="x" style="color:red;position:fixed"><img src="https://a.example/b.png" onerror="x" alt="a"><script>1</script></section>';
    const once = sanitizeCustomHtml(dirty);
    expect(sanitizeCustomHtml(once)).toBe(once);
  });
});

describe('sanitizePlainText (names and messages from public forms)', () => {
  it.each([
    ['  Asha Verma  ', 'Asha Verma'],
    ['<b>Bold</b> name', 'Bold name'],
    ['<script>alert(1)</script>Ravi', 'Ravi'],
    ['<img src=x onerror=alert(1)>Ravi', 'Ravi'],
    ['<a href="https://spam.example">Cheap SEO</a>', 'Cheap SEO'],
    ['line 1\nline 2', 'line 1\nline 2'],
    ['nul\u0000byte', 'nulbyte'],
    ['टी-शर्ट 200 पीस चाहिए', 'टी-शर्ट 200 पीस चाहिए'],
  ])('%j → %j', (input, expected) => {
    expect(sanitizePlainText(input)).toBe(expected);
  });

  it('keeps ordinary punctuation readable (stored as text, not HTML)', () => {
    expect(sanitizePlainText('R&D Garments "Pvt" Ltd – size 5 < 6')).toBe(
      'R&D Garments "Pvt" Ltd – size 5 < 6',
    );
    expect(sanitizePlainText("O'Brien & Sons")).toBe("O'Brien & Sons");
  });

  it('handles null / undefined', () => {
    expect(sanitizePlainText(null)).toBe('');
    expect(sanitizePlainText(undefined)).toBe('');
  });

  it('truncates to the maximum length', () => {
    expect(sanitizePlainText('x'.repeat(6000))).toHaveLength(5000);
    expect(sanitizePlainText('abcdefghij', 4)).toBe('abcd');
  });

  it('the result is PLAIN TEXT, not HTML: callers must escape it on output', () => {
    // Already-escaped markup is decoded back to characters. React escapes it again when
    // rendering; anything that builds HTML by string concatenation (e-mails, PDFs) must too.
    expect(sanitizePlainText('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('<script>alert(1)</script>');
    expect(sanitizePlainText('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
  });
});
