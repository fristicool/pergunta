import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['lucass-macbook-air.tail83f9d2.ts.net', '*.ts.net', '**.ts.net'],
  serverExternalPackages: ['better-sqlite3'],
  experimental: {
    turbopackPluginRuntimeStrategy: 'workerThreads',
  },
};

export default nextConfig;
