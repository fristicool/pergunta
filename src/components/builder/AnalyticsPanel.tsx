'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, RefreshCw } from 'lucide-react';
import type {
  FormAnalyticsSummary,
  PartialSubmissionRecord,
} from '@/lib/types';

export function AnalyticsPanel({ formId }: { formId: string }) {
  const [summary, setSummary] = useState<FormAnalyticsSummary | null>(null);
  const [partials, setPartials] = useState<PartialSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${formId}/analytics`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        summary?: FormAnalyticsSummary;
        partials?: PartialSubmissionRecord[];
        error?: string;
      };
      if (!res.ok || !data.summary) {
        setError(data.error || `Failed to load analytics (HTTP ${res.status})`);
      } else {
        setSummary(data.summary);
        setPartials(Array.isArray(data.partials) ? data.partials : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (loading && !summary) {
    return (
      <div className="flex items-center justify-center py-14 text-[13px] text-[#6F6D66]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading funnel analytics...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="inline-flex items-center gap-2 text-[12.5px] text-[#6F6D66]">
          <BarChart3 className="h-4 w-4 text-[#E04826]" />
          <span>Privacy-first Postgres analytics — zero cookies or third-party trackers.</span>
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#EBE9E4] bg-white px-2.5 py-1 text-[12px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
          {error}
        </div>
      )}

      {summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Views', value: summary.views },
              {
                label: 'Starts',
                value: summary.starts,
                sub: `${summary.startRate}% of views`,
              },
              { label: 'Submissions', value: summary.submissions },
              {
                label: 'Completion',
                value: `${summary.completionRate}%`,
                sub: `${summary.partialCount} partial`,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-xl border border-[#EBE9E4] bg-white p-4"
              >
                <div className="text-[11.5px] font-medium uppercase tracking-[0.04em] text-[#6F6D66]">
                  {card.label}
                </div>
                <div className="mt-1 font-mono text-[24px] font-bold tabular-nums text-[#191919]">
                  {card.value}
                </div>
                {card.sub && (
                  <div className="mt-0.5 text-[11.5px] text-[#9B9A97]">
                    {card.sub}
                  </div>
                )}
              </div>
            ))}
          </div>

          {summary.steps.length > 0 && (
            <div className="space-y-3 rounded-xl border border-[#EBE9E4] bg-white p-5">
              <h3 className="text-[13.5px] font-semibold text-[#191919]">
                Step funnel &amp; drop-off
              </h3>
              <div className="space-y-2.5">
                {summary.steps.map((step) => {
                  const pct =
                    summary.views > 0
                      ? Math.min(100, Math.round((step.views / summary.views) * 100))
                      : 0;
                  return (
                    <div key={step.stepIndex} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-[#191919]">
                          Step {step.stepIndex + 1}
                        </span>
                        <span className="font-mono text-[#6F6D66] tabular-nums">
                          {step.views} sessions · {step.dropOffRate}% drop-off
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#FAF9F7]">
                        <div
                          className="h-full rounded-full bg-[#E04826]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="text-[13.5px] font-semibold text-[#191919]">
              Partial submissions ({partials.length})
            </h3>
            {partials.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D3D0C8] bg-white px-5 py-8 text-center text-[13px] text-[#6F6D66]">
                No in-progress partial submissions captured yet. Multi-step
                forms automatically save partial progress as respondents advance.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#EBE9E4] bg-white">
                <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7] text-[11.5px] font-medium text-[#6F6D66]">
                      <th className="px-4 py-2.5">Step</th>
                      <th className="px-4 py-2.5">Captured Values</th>
                      <th className="px-4 py-2.5">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBE9E4]">
                    {partials.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[#191919]">
                          Step {p.stepIndex + 1}
                        </td>
                        <td className="max-w-[360px] truncate px-4 py-3 font-mono text-[11.5px] text-[#6F6D66]">
                          {JSON.stringify(p.values)}
                        </td>
                        <td
                          suppressHydrationWarning
                          className="whitespace-nowrap px-4 py-3 text-[#6F6D66]"
                        >
                          {p.updatedAt.slice(0, 16).replace('T', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
