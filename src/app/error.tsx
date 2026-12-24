'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[pergunta/error]', error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F7] px-6 text-center text-[#191919]">
      <div className="max-w-md space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-8">
        <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#E04826]">
          Something went wrong
        </div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">
          Unable to load this page
        </h1>
        <p className="text-[14px] leading-relaxed text-[#6F6D66]">
          An unexpected error occurred. Try again or return to the homepage.
        </p>
        {error.digest && (
          <p className="font-mono text-[11px] text-[#9B9A97]">
            Ref: {error.digest}
          </p>
        )}
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-9 items-center rounded-md bg-[#191919] px-4 text-[13px] font-medium text-white hover:bg-[#2F2F2F]"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13px] font-medium text-[#191919] hover:bg-[#FAF9F7]"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
