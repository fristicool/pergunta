import Link from 'next/link';
import { SHOWCASE_DEMO_PATH } from '@/lib/site';
import { BrandMark } from './BrandMark';

export function SiteFooter() {
  return (
    <footer className="border-t border-[#EBE9E4] bg-[#FAF9F7]">
      <div className="mx-auto max-w-[1160px] px-5 py-12 sm:px-6">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
          <div className="col-span-2 md:col-span-1">
            <Link href="/" className="inline-flex items-center gap-2 text-[#191919]">
              <BrandMark />
              <span className="text-[14px] font-semibold tracking-[-0.015em]">
                Pergunta
              </span>
            </Link>
            <p className="mt-3 max-w-[240px] text-[13px] leading-relaxed text-[#787774]">
              The programmable form platform for teams. Sandboxed client &amp;
              server scripts, KV state, HMAC webhooks, EU payments, and MIT
              self-hosting.
            </p>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
              Documentation
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-[#787774]">
              <li><Link href="/docs" className="hover:text-[#37352F]">Overview &amp; Lifecycle</Link></li>
              <li><Link href="/docs/quickstart" className="hover:text-[#37352F]">Quickstart</Link></li>
              <li><Link href="/docs/blocks" className="hover:text-[#37352F]">Blocks Reference (28)</Link></li>
              <li><Link href="/docs/expressions" className="hover:text-[#37352F]">Expressions</Link></li>
              <li><Link href="/docs/client-scripts" className="hover:text-[#37352F]">Client Scripts</Link></li>
              <li><Link href="/docs/server-scripts" className="hover:text-[#37352F]">Server Scripts</Link></li>
              <li><Link href="/docs/devtools" className="hover:text-[#37352F]">DevTools &amp; Test Bench</Link></li>
              <li><Link href="/docs/embed" className="hover:text-[#37352F]">Embed SDK</Link></li>
              <li><Link href="/docs/cli" className="hover:text-[#37352F]">CLI &amp; CI Testing</Link></li>
              <li><Link href="/docs/self-hosting" className="hover:text-[#37352F]">Self-Hosting</Link></li>
            </ul>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
              Explore
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-[#787774]">
              <li><Link href="/pricing" className="hover:text-[#37352F]">Pricing</Link></li>
              <li><Link href="/templates" className="hover:text-[#37352F]">Templates</Link></li>
              <li><Link href="/docs/recipes" className="hover:text-[#37352F]">Developer Recipes</Link></li>
              <li><Link href="/vs/tally" className="hover:text-[#37352F]">Pergunta vs Tally</Link></li>
              <li><Link href="/vs/typeform" className="hover:text-[#37352F]">Pergunta vs Typeform</Link></li>
              <li><Link href="/vs/formsort" className="hover:text-[#37352F]">Pergunta vs Formsort</Link></li>
              <li><Link href="/vs/fillout" className="hover:text-[#37352F]">Pergunta vs Fillout</Link></li>
              <li><Link href="/vs/custom-code" className="hover:text-[#37352F]">Pergunta vs Custom Code</Link></li>
              <li><Link href={SHOWCASE_DEMO_PATH} className="hover:text-[#37352F]">Live Checkout Demo</Link></li>
            </ul>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
              Machine-Readable
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-[#787774]">
              <li><Link href="/docs/json-schema" className="hover:text-[#37352F]">JSON Schema</Link></li>
              <li><a href="/llms.txt" className="hover:text-[#37352F]">llms.txt</a></li>
              <li><a href="/llms-full.txt" className="hover:text-[#37352F]">llms-full.txt</a></li>
              <li><a href="/sitemap.xml" className="hover:text-[#37352F]">sitemap.xml</a></li>
              <li><a href="/robots.txt" className="hover:text-[#37352F]">robots.txt</a></li>
            </ul>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
              Legal
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-[#787774]">
              <li><Link href="/privacy" className="hover:text-[#37352F]">Privacy (GDPR)</Link></li>
              <li><Link href="/dpa" className="hover:text-[#37352F]">GDPR DPA</Link></li>
              <li><Link href="/terms" className="hover:text-[#37352F]">Terms of Service</Link></li>
              <li><Link href="/imprint" className="hover:text-[#37352F]">Imprint &amp; Contact</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col justify-between gap-2 border-t border-[#EBE9E4] pt-6 text-[12px] text-[#9B9A97] sm:flex-row">
          <span>© 2026 Pergunta (pergunta.eu)</span>
          <span>Built on Next.js 16, PostgreSQL, QuickJS WASM, and Cloudflare R2</span>
        </div>
      </div>
    </footer>
  );
}
