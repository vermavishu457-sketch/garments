import { expect, test } from '@playwright/test';

/**
 * Machine-readable entry points for search engines and AI assistants.
 * Fetched with the API client (no browser) — exactly what a crawler receives.
 */
test.describe('robots.txt, sitemap.xml, llms.txt', () => {
  test('robots.txt allows public content, blocks private areas and lists the sitemap', async ({
    request,
  }) => {
    const response = await request.get('/robots.txt');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/plain');
    const body = await response.text();

    expect(body).toMatch(/^User-Agent: \*$/im);
    expect(body).toMatch(/^Allow: \/$/im);
    for (const path of ['/admin', '/account', '/api/', '/cart', '/checkout', '/preview', '/hi/account']) {
      expect(body, `robots.txt should disallow ${path}`).toMatch(new RegExp(`^Disallow: ${path}$`, 'im'));
    }
    // never block the public "payments" help page by accident (prefix rules are easy to get wrong)
    expect(body).not.toMatch(/^Disallow: \/pay$/im);
    expect(body).toMatch(/^Sitemap: https?:\/\/\S+\/sitemap\.xml$/im);
    // AI search crawlers are explicitly welcome on public content
    expect(body).toMatch(/^User-Agent: GPTBot$/im);
    expect(body).toMatch(/^User-Agent: ClaudeBot$/im);
  });

  test('sitemap.xml lists the key pages in both languages', async ({ request }) => {
    const response = await request.get('/sitemap.xml');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/xml/);
    const body = await response.text();

    expect(body).toContain('<urlset');
    const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
    expect(locs.length).toBeGreaterThan(10);
    for (const path of [
      '/',
      '/hi',
      '/bulk-order',
      '/hi/bulk-order',
      '/how-to-order',
      '/products',
      '/products/t-shirts',
      '/products/t-shirts/classic-crew-neck-t-shirt-180-gsm',
    ]) {
      expect(locs, `sitemap should contain ${path}`).toContain(path);
    }
    // private / transactional URLs never appear
    expect(locs.filter((path) => /^\/(hi\/)?(admin|account|cart|checkout|preview|login)/.test(path))).toEqual(
      [],
    );
    // language alternates are declared for translated pages
    expect(body).toMatch(/hreflang="hi-IN"/);
  });

  test('llms.txt is a factual Markdown summary of the business', async ({ request }) => {
    const response = await request.get('/llms.txt');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/text\/(markdown|plain)/);
    const body = await response.text();

    expect(body).toMatch(/^# \S+/m); // "# <Brand name>"
    expect(body).toMatch(/^> .+/m); // one-paragraph summary
    expect(body).toContain('## What we manufacture');
    expect(body).toContain('## How to order');
    expect(body).toContain('## Contact');
    expect(body).toMatch(/MOQ/);
    expect(body).toMatch(/\/bulk-order/);
    // it is Markdown for machines, never an HTML page
    expect(body).not.toMatch(/<html|<body/i);
  });

  test('llms-full.txt and the image sitemap respond too', async ({ request }) => {
    const full = await request.get('/llms-full.txt');
    expect(full.status()).toBe(200);
    expect(await full.text()).toMatch(/^# \S+/m);

    const images = await request.get('/image-sitemap.xml');
    expect(images.status()).toBe(200);
    expect(await images.text()).toContain('<urlset');
  });
});
