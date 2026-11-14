import type { NextConfig } from 'next';
import bundleAnalyzer from '@next/bundle-analyzer';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./lib/i18n/request.ts');
const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });

const isDev = process.env.NODE_ENV !== 'production';

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

// `upgrade-insecure-requests` must only be sent by a real HTTPS deployment: on a local
// production run (http://localhost) it would rewrite every sub-request to https and break it.
const servedOverHttps =
  !isDev && (Boolean(process.env.VERCEL) || (process.env.NEXT_PUBLIC_SITE_URL ?? '').startsWith('https://'));

const supabaseHost = hostOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseOrigin = supabaseHost ? `https://${supabaseHost}` : '';
const supabaseWs = supabaseHost ? `wss://${supabaseHost}` : '';

/**
 * Content-Security-Policy.
 * Public pages are statically rendered / ISR, so a per-request nonce is not
 * possible without giving up caching. We therefore allow inline scripts but
 * lock every other directive to an explicit allow-list.
 */
const csp = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval'" : ''} https://checkout.razorpay.com https://www.googletagmanager.com https://connect.facebook.net https://challenges.cloudflare.com https://va.vercel-scripts.com`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob: ${supabaseOrigin} https://www.google-analytics.com https://www.facebook.com https://i.ytimg.com`,
  `media-src 'self' blob: ${supabaseOrigin}`,
  `font-src 'self' data:`,
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs} https://api.razorpay.com https://lumberjack.razorpay.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.facebook.com https://vitals.vercel-insights.com`,
  `frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://www.youtube-nocookie.com https://www.youtube.com https://www.google.com https://challenges.cloudflare.com`,
  `frame-ancestors 'self'`,
  `form-action 'self'`,
  `base-uri 'self'`,
  `object-src 'none'`,
  servedOverHttps ? 'upgrade-insecure-requests' : '',
]
  .filter(Boolean)
  .join('; ')
  .replace(/\s{2,}/g, ' ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")',
  },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [60, 75, 85],
    deviceSizes: [360, 414, 640, 768, 1024, 1280, 1536, 1920],
    imageSizes: [48, 96, 160, 240, 320, 480],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: supabaseHost
      ? [
          {
            protocol: 'https',
            hostname: supabaseHost.split(':')[0]!,
            pathname: '/storage/v1/object/public/**',
          },
        ]
      : [],
  },
  experimental: {
    // Tree-shake icon / UI barrels so each route only ships what it uses.
    optimizePackageImports: ['lucide-react', 'recharts'],
    serverActions: { bodySizeLimit: '12mb' },
  },
  serverExternalPackages: ['sharp', 'pdf-lib'],
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/placeholders/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
};

export default withBundleAnalyzer(withNextIntl(nextConfig));
