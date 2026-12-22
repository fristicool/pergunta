import Link from 'next/link';
import { SHOWCASE_DEMO_PATH } from '@/lib/site';
import { AuthNavCta } from './AuthNavCta';
import { BrandMark } from './BrandMark';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#EBE9E4] bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-4 px-5 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-[#191919] transition-opacity hover:opacity-80"
          >
            <BrandMark />
            <span className="text-[14px] font-semibold tracking-[-0.015em]">
              Pergunta
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-1 text-[13px] md:flex"
          >
            <Link
              href="/docs"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              Docs
            </Link>
            <Link
              href="/docs/recipes"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              Recipes
            </Link>
            <Link
              href="/templates"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              Templates
            </Link>
            <Link
              href="/vs/tally"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              vs Tally
            </Link>
            <Link
              href="/pricing"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              Pricing
            </Link>
            <Link
              href={SHOWCASE_DEMO_PATH}
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F4F2EE] hover:text-[#37352F]"
            >
              Live Demo
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <AuthNavCta />

          {/* Lightweight zero-JS mobile navigation menu */}
          <details className="relative md:hidden">
            <summary
              aria-label="Open navigation menu"
              className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-md border border-[#EBE9E4] text-[#37352F] hover:bg-[#F4F2EE] [&::-webkit-details-marker]:hidden"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.5 4h11M2.5 8h11M2.5 12h11"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </summary>
            <nav
              aria-label="Mobile"
              className="absolute right-0 top-10 z-50 flex w-48 flex-col rounded-lg border border-[#EBE9E4] bg-white p-1.5 text-[13px] shadow-lg"
            >
              <Link href="/docs" className="rounded-md px-3 py-2 text-[#37352F] hover:bg-[#F4F2EE]">Docs</Link>
              <Link href="/docs/recipes" className="rounded-md px-3 py-2 text-[#37352F] hover:bg-[#F4F2EE]">Recipes</Link>
              <Link href="/templates" className="rounded-md px-3 py-2 text-[#37352F] hover:bg-[#F4F2EE]">Templates</Link>
              <Link href="/vs/tally" className="rounded-md px-3 py-2 text-[#37352F] hover:bg-[#F4F2EE]">vs Tally</Link>
              <Link href="/pricing" className="rounded-md px-3 py-2 text-[#37352F] hover:bg-[#F4F2EE]">Pricing</Link>
              <Link href={SHOWCASE_DEMO_PATH} className="rounded-md px-3 py-2 text-[#E04826] font-medium hover:bg-[#FEF3F0]">Live Demo</Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
