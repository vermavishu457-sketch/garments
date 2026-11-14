import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/env';

/**
 * robots.txt
 *  · private / transactional areas are blocked for everyone (with and without /hi)
 *  · AI search crawlers are explicitly welcome on public content (GEO)
 *  · /api is blocked except the Open Graph image route, which social and search
 *    crawlers must be able to fetch
 *
 * A crawler that matches a named group ignores the `*` group, so the disallow
 * list is repeated in both groups.
 */
const PRIVATE_PATHS = [
  '/admin',
  '/account',
  '/api/',
  '/auth/',
  '/cart',
  '/checkout',
  '/order', // prefix match: also covers /orders (never add '/pay' here – it would block /payments)
  '/quote/',
  '/preview',
  '/dev',
  '/login',
  '/signup',
  '/otp',
  '/forgot-password',
  '/reset-password',
];

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'CCBot',
];

export default function robots(): MetadataRoute.Robots {
  const disallow = [
    ...PRIVATE_PATHS,
    ...PRIVATE_PATHS.filter((p) => !p.startsWith('/api') && !p.startsWith('/auth')).map((p) => `/hi${p}`),
  ];
  const allow = ['/', '/api/og', '/llms.txt', '/llms-full.txt'];
  return {
    rules: [
      { userAgent: '*', allow, disallow },
      { userAgent: AI_CRAWLERS, allow, disallow },
    ],
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/image-sitemap.xml`],
    host: SITE_URL,
  };
}
