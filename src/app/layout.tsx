import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ScriptForm — Programmable Form Builder',
  description:
    'Minimalist, scriptable form builder with live expressions, client hooks, and sandboxed server-side submission handlers.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--bg-page)] text-[var(--fg-primary)] antialiased">
        {children}
      </body>
    </html>
  );
}
