import type { NextConfig } from 'next';

const envAllowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const baseSecurityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  ...(process.env.NODE_ENV === 'production'
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  compress: true,
  ...(envAllowedDevOrigins.length > 0
    ? { allowedDevOrigins: envAllowedDevOrigins }
    : {}),
  serverExternalPackages: [
    'pg',
    '@electric-sql/pglite',
    'quickjs-emscripten-core',
    '@jitl/quickjs-ng-wasmfile-release-sync',
    'nodemailer',
  ],
  outputFileTracingIncludes: {
    '/**': [
      './node_modules/@jitl/quickjs-ng-wasmfile-release-sync/dist/**/*',
      './node_modules/@electric-sql/pglite/dist/**/*',
    ],
  },
  experimental: {
    turbopackPluginRuntimeStrategy: 'workerThreads',
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: baseSecurityHeaders,
      },
      {
        source: '/((?!f/).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none';",
          },
        ],
      },
      {
        source: '/f/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors *; base-uri 'self'; object-src 'none';",
          },
        ],
      },
      {
        source: '/embed.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
    ];
  },
};

export default nextConfig;
