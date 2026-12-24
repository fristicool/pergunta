import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F7] px-6 text-center text-[#191919]">
      <div className="max-w-md space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-8">
        <div className="font-mono text-[12px] font-semibold uppercase tracking-[0.06em] text-[#E04826]">
          404
        </div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">
          Page not found
        </h1>
        <p className="text-[14px] leading-relaxed text-[#6F6D66]">
          The page or form you are looking for does not exist or has been moved.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-md bg-[#191919] px-4 text-[13px] font-medium text-white hover:bg-[#2F2F2F]"
          >
            Go home
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13px] font-medium text-[#191919] hover:bg-[#FAF9F7]"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
