import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ScriptForm — Programmable Form Builder',
  description:
    'Minimalist, Tally-inspired programmable form builder with live expressions, client hooks, URL prefill, and sandboxed server-side submission handlers.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--surface-canvas)] text-[var(--text-primary)] antialiased selection:bg-[rgba(0,112,215,0.14)]">
        {children}
      </body>
    </html>
  );
}
