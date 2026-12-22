import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { getDocsSidebarGroups } from '@/lib/docs-content';
import { RECIPE_ARTICLES } from '@/lib/recipes-content';
import type { BreadcrumbItem } from '@/lib/site';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

interface DocsShellProps {
  activePath: string;
  breadcrumbs: BreadcrumbItem[];
  children: React.ReactNode;
}

export function DocsShell({
  activePath,
  breadcrumbs,
  children,
}: DocsShellProps) {
  const groups = getDocsSidebarGroups();

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />

      <div className="mx-auto flex w-full max-w-[1160px] flex-1 flex-col gap-8 px-5 py-8 sm:px-6 lg:flex-row lg:gap-12 lg:py-10">
        {/* Sidebar */}
        <aside className="w-full shrink-0 lg:w-[230px]">
          <nav
            aria-label="Documentation"
            className="space-y-6 lg:sticky lg:top-20"
          >
            {groups.map((group) => (
              <div key={group.label}>
                <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#9B9A97]">
                  {group.label}
                </div>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = activePath === item.path;
                    return (
                      <li key={item.slug}>
                        <Link
                          href={item.path}
                          className={`block rounded-r-md px-2.5 py-1.5 text-[13.5px] transition-colors ${
                            active
                              ? 'border-l-2 border-[#E04826] bg-[#FAF9F7] font-medium text-[#191919]'
                              : 'border-l-2 border-transparent text-[#787774] hover:bg-[#FAF9F7] hover:text-[#37352F]'
                          }`}
                        >
                          {item.navTitle}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <div>
              <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#9B9A97]">
                Recipes
              </div>
              <ul className="space-y-0.5">
                <li>
                  <Link
                    href="/docs/recipes"
                    className={`block rounded-r-md px-2.5 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/docs/recipes'
                        ? 'border-l-2 border-[#E04826] bg-[#FAF9F7] font-medium text-[#191919]'
                        : 'border-l-2 border-transparent text-[#787774] hover:bg-[#FAF9F7] hover:text-[#37352F]'
                    }`}
                  >
                    All Recipes
                  </Link>
                </li>
                {RECIPE_ARTICLES.map((recipe) => {
                  const active = activePath === recipe.path;
                  return (
                    <li key={recipe.slug}>
                      <Link
                        href={recipe.path}
                        className={`block rounded-r-md px-2.5 py-1.5 text-[13.5px] transition-colors ${
                          active
                            ? 'border-l-2 border-[#E04826] bg-[#FAF9F7] font-medium text-[#191919]'
                            : 'border-l-2 border-transparent text-[#787774] hover:bg-[#FAF9F7] hover:text-[#37352F]'
                        }`}
                      >
                        {recipe.shortTitle}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div>
              <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#9B9A97]">
                Compare &amp; Templates
              </div>
              <ul className="space-y-0.5">
                <li>
                  <Link
                    href="/templates"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/templates'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Templates Gallery
                  </Link>
                </li>
                <li>
                  <Link
                    href="/pricing"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/pricing'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pricing
                  </Link>
                </li>
                <li>
                  <Link
                    href="/vs/tally"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/vs/tally'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pergunta vs Tally
                  </Link>
                </li>
                <li>
                  <Link
                    href="/vs/typeform"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/vs/typeform'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pergunta vs Typeform
                  </Link>
                </li>
                <li>
                  <Link
                    href="/vs/formsort"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/vs/formsort'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pergunta vs Formsort
                  </Link>
                </li>
                <li>
                  <Link
                    href="/vs/fillout"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/vs/fillout'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pergunta vs Fillout
                  </Link>
                </li>
                <li>
                  <Link
                    href="/vs/custom-code"
                    className={`block rounded-md px-2 py-1.5 text-[13.5px] transition-colors ${
                      activePath === '/vs/custom-code'
                        ? 'bg-[#F5F5F4] font-medium text-[#191919]'
                        : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                    }`}
                  >
                    Pergunta vs Custom Code
                  </Link>
                </li>
              </ul>
            </div>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 max-w-[780px]">
          <nav
            aria-label="Breadcrumb"
            className="mb-6 flex flex-wrap items-center gap-1 text-[12.5px] text-[#9B9A97]"
          >
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.path} className="inline-flex items-center gap-1">
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5" />}
                {idx === breadcrumbs.length - 1 ? (
                  <span className="text-[#37352F]">{crumb.name}</span>
                ) : (
                  <Link href={crumb.path} className="hover:text-[#37352F]">
                    {crumb.name}
                  </Link>
                )}
              </span>
            ))}
          </nav>

          {children}
        </main>
      </div>

      <SiteFooter />
    </div>
  );
}
