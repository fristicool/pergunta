import type { Metadata, Viewport } from 'next';
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE_DEFAULT,
  SITE_URL,
} from '@/lib/site';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#161615' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: SITE_TITLE_DEFAULT,
    template: '%s — Pergunta',
  },
  description: SITE_DESCRIPTION,
  keywords: [
    'programmable form builder',
    'developer form builder',
    'Tally alternative for developers',
    'Typeform alternative',
    'JavaScript form builder',
    'sandboxed form scripts',
    'HMAC signed webhooks',
    'self-hosted form builder',
    'form as code JSON schema',
    'PostgreSQL form builder',
    'Coolify form builder',
    'EU VAT form validation',
  ],
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE_DEFAULT,
    description: SITE_DESCRIPTION,
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE_DEFAULT,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--surface-canvas)] text-[var(--text-primary)] antialiased selection:bg-[rgba(224,72,38,0.14)]">
        {children}
      </body>
    </html>
  );
}
