'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Plus, Terminal, Trash2 } from 'lucide-react';
import type { ApiTokenRecord } from '@/lib/types';

export function ApiTokensPanel() {
  const [tokens, setTokens] = useState<ApiTokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/tokens', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        tokens?: ApiTokenRecord[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Failed to load API tokens');
      } else {
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    setNewRawToken(null);
    try {
      const res = await fetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: ApiTokenRecord;
        rawToken?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.rawToken) {
        setError(data.error || 'Failed to create API token');
      } else {
        setTokens((prev) => [data.token!, ...prev]);
        setNewRawToken(data.rawToken);
        setName('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (revokingId) return;
    setRevokingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/tokens?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Failed to revoke token');
      } else {
        setTokens((prev) => prev.filter((t) => t.id !== id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyToken = async () => {
    if (!newRawToken) return;
    try {
      await navigator.clipboard.writeText(newRawToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="mx-auto max-w-[880px] space-y-8 px-6 py-10 sm:px-8">
      <header className="space-y-1 border-b border-[#EFEFEE] pb-5">
        <h1 className="inline-flex items-center gap-2 text-[24px] font-bold tracking-[-0.025em] text-[#191919]">
          <KeyRound className="h-5 w-5 text-[#E04826]" />
          API Tokens
        </h1>
        <p className="text-[13.5px] text-[#6F6D66]">
          Generate personal <code className="rounded bg-[#F3F3F1] px-1 py-0.5 font-mono text-[12px]">pg_live_</code>{' '}
          tokens for <code className="rounded bg-[#F3F3F1] px-1 py-0.5 font-mono text-[12px]">@pergunta/cli</code>,
          CI pipelines, and REST API automation. Tokens are shown only once when created.
        </p>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
          {error}
        </div>
      )}

      {newRawToken && (
        <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-emerald-900">
              Token created — copy it now, it will not be shown again
            </p>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[12px] font-medium text-emerald-800 hover:bg-emerald-50"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy token'}
            </button>
          </div>
          <code className="block break-all rounded-md border border-emerald-200 bg-white px-3 py-2 font-mono text-[12.5px] text-[#191919]">
            {newRawToken}
          </code>
          <div className="flex items-start gap-2 rounded-md bg-[#191919] px-3 py-2 font-mono text-[12px] text-[#EAE8E3]">
            <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9B9A97]" />
            <span className="break-all">
              export PERGUNTA_TOKEN=&quot;{newRawToken}&quot;
            </span>
          </div>
        </div>
      )}

      <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Token name (e.g. GitHub Actions CI)"
          aria-label="Token name"
          maxLength={120}
          className="h-9 min-w-[240px] flex-1 rounded-md border border-[#EBE9E4] bg-white px-3 text-[13px] text-[#191919] placeholder:text-[#9B9A97] focus:border-[#191919] focus:outline-none"
        />
        <button
          type="submit"
          disabled={creating || !name.trim()}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-[#191919] px-3.5 text-[13px] font-medium text-white hover:bg-[#2F2F2F] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {creating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          <span>Create token</span>
        </button>
      </form>

      <div className="overflow-hidden rounded-lg border border-[#EBE9E4] bg-white">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] text-[#787774]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading tokens…</span>
          </div>
        ) : tokens.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-[#787774]">
            No API tokens yet. Create one above to authenticate <code className="font-mono">@pergunta/cli</code>.
          </div>
        ) : (
          <div className="divide-y divide-[#EFEFEE]">
            {tokens.map((tok) => (
              <div
                key={tok.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-[#191919]">
                    {tok.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#787774]">
                    <code className="font-mono text-[#55534E]">{tok.prefix}…</code>
                    <span>
                      Created {new Date(tok.createdAt).toLocaleDateString()}
                    </span>
                    {tok.lastUsedAt && (
                      <span>
                        Last used {new Date(tok.lastUsedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevoke(tok.id)}
                  disabled={revokingId === tok.id}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#EBE9E4] px-2.5 py-1 text-[12px] font-medium text-[#D44C47] transition-colors hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                >
                  {revokingId === tok.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>Revoke</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
