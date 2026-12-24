'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F7] px-6 text-center text-[#191919]">
        <div className="max-w-md space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-8">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#E04826]">
            Application error
          </div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">
            Something unexpected happened
          </h1>
          {error.digest && (
            <p className="font-mono text-[11px] text-[#9B9A97]">
              Ref: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-9 items-center rounded-md bg-[#191919] px-4 text-[13px] font-medium text-white hover:bg-[#2F2F2F]"
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
