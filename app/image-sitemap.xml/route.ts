import { SITE_URL } from '@/lib/env';
import { getIndexableCatalog, parseProductImages } from '@/lib/seo/catalog-facts';
import { absoluteUrl } from '@/lib/seo/jsonld';
import { xmlEscape, xmlResponse } from '@/lib/seo/xml';

/**
 * Image sitemap (Google image extension): every product photo and category
 * image, attached to the page it appears on. Complements /sitemap.xml.
 */
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  const { products, categories } = await getIndexableCatalog();
  const categorySlug = new Map(categories.map((c) => [c.id, c.slug]));
  const urls: string[] = [];

  const block = (path: string, images: string[]) => {
    if (images.length === 0) return;
    urls.push(
      `<url><loc>${xmlEscape(`${SITE_URL}${path}`)}</loc>${images
        .slice(0, 50)
        .map((src) => `<image:image><image:loc>${xmlEscape(absoluteUrl(src))}</image:loc></image:image>`)
        .join('')}</url>`,
    );
  };

  for (const category of categories) {
    if (!category.image || !products.some((p) => p.category_id === category.id)) continue;
    block(`/products/${category.slug}`, [category.image]);
  }
  for (const product of products) {
    block(
      `/products/${categorySlug.get(product.category_id ?? '') ?? 'all'}/${product.slug}`,
      parseProductImages(product.images).map((image) => image.url),
    );
  }

  return xmlResponse(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`,
  );
}
