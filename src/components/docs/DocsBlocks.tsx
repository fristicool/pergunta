import { AlertTriangle, Info } from 'lucide-react';
import type { DocBlockContent } from '@/lib/docs-content';

export function DocsBlocks({ blocks }: { blocks: DocBlockContent[] }) {
  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        if (block.kind === 'p') {
          return (
            <p
              key={index}
              className="text-[15px] leading-[1.7] text-[#37352F]"
            >
              {block.text}
            </p>
          );
        }

        if (block.kind === 'h3') {
          return (
            <h3
              key={index}
              className="pt-2 text-[17px] font-semibold tracking-[-0.015em] text-[#191919]"
            >
              {block.text}
            </h3>
          );
        }

        if (block.kind === 'ul') {
          return (
            <ul
              key={index}
              className="list-disc space-y-2 pl-5 text-[14.5px] leading-[1.65] text-[#37352F]"
            >
              {block.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          );
        }

        if (block.kind === 'ol') {
          return (
            <ol
              key={index}
              className="list-decimal space-y-2 pl-5 text-[14.5px] leading-[1.65] text-[#37352F]"
            >
              {block.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          );
        }

        if (block.kind === 'note') {
          const isWarn = block.tone === 'warning';
          return (
            <aside
              key={index}
              className={`flex gap-3 rounded-lg border px-4 py-3.5 text-[14px] leading-relaxed ${
                isWarn
                  ? 'border-[#F5D0A9] bg-[#FFFBEB] text-[#78350F]'
                  : 'border-[#EBE9E4] bg-[#FAF9F7] text-[#37352F]'
              }`}
            >
              {isWarn ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E04826]" />
              )}
              <div>
                <div className="font-semibold">{block.title}</div>
                <p className="mt-0.5 opacity-90">{block.text}</p>
              </div>
            </aside>
          );
        }

        if (block.kind === 'code') {
          return (
            <figure
              key={index}
              className="overflow-hidden rounded-lg border border-[#2A2A28] bg-[#191918]"
            >
              <div className="flex items-center justify-between border-b border-[#2A2A28] px-4 py-2 text-[11.5px] font-mono text-[#A8A7A2]">
                <span>{block.filename || block.language}</span>
                <span className="uppercase tracking-[0.06em] text-[#7C7B76]">
                  {block.language}
                </span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.65] text-[#ECEBE8]">
                <code>{block.code}</code>
              </pre>
            </figure>
          );
        }

        if (block.kind === 'table') {
          return (
            <div
              key={index}
              className="overflow-x-auto rounded-lg border border-[#EBEBEA]"
            >
              <table className="w-full min-w-[540px] border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-[#EBEBEA] bg-[#FBFBFB]">
                    {block.headers.map((header, i) => (
                      <th
                        key={i}
                        className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEBEA] bg-white">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="align-top">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-4 py-2.5 leading-relaxed ${
                            cIdx === 0
                              ? 'font-mono text-[12.5px] font-medium text-[#191919]'
                              : 'text-[#37352F]'
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
