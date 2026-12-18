import Link from 'next/link';
import { SHOWCASE_DEMO_PATH } from '@/lib/site';
import { AuthNavCta } from './AuthNavCta';
import { BrandMark } from './BrandMark';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#EBEBEA] bg-white/95 backdrop-blur">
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
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              Docs
            </Link>
            <Link
              href="/docs/recipes"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              Recipes
            </Link>
            <Link
              href="/templates"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              Templates
            </Link>
            <Link
              href="/vs/tally"
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              vs Tally
            </Link>
            <Link
              href={SHOWCASE_DEMO_PATH}
              className="rounded-md px-2.5 py-1.5 text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              Live Demo
            </Link>
          </nav>
        </div>

        <AuthNavCta />
      </div>
    </header>
  );
}
