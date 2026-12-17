'use client';

import { ArrowRight, Loader2 } from 'lucide-react';
import { FORM_TEMPLATES } from '@/lib/templates';

interface TemplatesGalleryProps {
  creatingTemplateId: string | null;
  onUseTemplate: (templateId: string) => Promise<void>;
}

export function TemplatesGallery({
  creatingTemplateId,
  onUseTemplate,
}: TemplatesGalleryProps) {
  const isAnyCreating = creatingTemplateId !== null;

  return (
    <div className="mx-auto max-w-[880px] px-6 py-10 sm:px-8">
      {/* Header */}
      <header className="pb-7">
        <h1 className="text-[24px] font-bold leading-tight tracking-[-0.025em] text-[#37352F]">
          Templates
        </h1>
        <p className="mt-1.5 text-[14px] text-[#787774]">
          Start from a scriptable form and customize everything.
        </p>
      </header>

      {/* 2-Column Clean Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {FORM_TEMPLATES.map((template) => {
          const isCreatingThis = creatingTemplateId === template.id;
          const highlights = template.highlights.slice(0, 3);

          return (
            <article
              key={template.id}
              className="flex flex-col justify-between rounded-md border border-[#EBEBEA] bg-white p-5 transition-colors hover:border-[#C8C8C5]"
            >
              <div>
                {/* Icon & Category */}
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[20px] leading-none"
                    aria-hidden="true"
                  >
                    {template.icon}
                  </span>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]">
                    {template.category}
                  </span>
                </div>

                {/* Title & Description */}
                <h2 className="mt-3.5 text-[15px] font-semibold tracking-[-0.015em] text-[#37352F]">
                  {template.name}
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#787774]">
                  {template.description}
                </p>

                {/* Quiet bullet highlights (max 3) */}
                {highlights.length > 0 && (
                  <ul className="mt-4 space-y-1.5 border-t border-[#EFEFEE] pt-3.5">
                    {highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-2 text-[12px] text-[#787774]"
                      >
                        <span
                          className="h-1 w-1 shrink-0 rounded-full bg-[#B4B4B0]"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Action */}
              <div className="mt-5 pt-1">
                <button
                  type="button"
                  onClick={() => onUseTemplate(template.id)}
                  disabled={isAnyCreating}
                  className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#DFDFDE] bg-white px-3 text-[13px] font-medium text-[#37352F] transition-colors hover:border-[#191919] hover:bg-[#191919] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCreatingThis ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Creating…</span>
                    </>
                  ) : (
                    <>
                      <span>Use template</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
