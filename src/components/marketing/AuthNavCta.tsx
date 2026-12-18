'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

export function AuthNavCta() {
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean } | null) => {
        if (active && data?.authenticated) {
          setAuthenticated(true);
        }
      })
      .catch(() => {
        // Ignore network errors — default links stay valid
      });
    return () => {
      active = false;
    };
  }, []);

  if (authenticated) {
    return (
      <Link
        href="/dashboard"
        className="inline-flex h-8 items-center rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
      >
        Dashboard
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Link
        href="/dashboard"
        className="hidden h-8 items-center rounded-md px-2.5 text-[13px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] sm:inline-flex"
      >
        Sign in
      </Link>
      <Link
        href="/dashboard"
        className="inline-flex h-8 items-center rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
      >
        Start building
      </Link>
    </div>
  );
}
