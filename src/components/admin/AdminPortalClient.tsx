'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  Check,
  Database,
  FileText,
  Layers,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  AdminWorkspaceSummary,
  PlatformAdminOverview,
} from '@/db/queries';
import type { PlatformAdminDiagnostics } from '@/lib/admin';
import type { PublicAuthUser, WorkspacePlan } from '@/lib/types';
import { BrandMark } from '@/components/marketing/BrandMark';

interface AdminPortalClientProps {
  initialOverview: PlatformAdminOverview;
  initialWorkspaces: AdminWorkspaceSummary[];
  initialDiagnostics: PlatformAdminDiagnostics;
  user: PublicAuthUser;
}

const PLAN_BADGE: Record<WorkspacePlan, string> = {
  free: 'bg-[#F3F3F1] text-[#6F6D66] border-[#EBE9E4]',
  pro: 'bg-[#FEF3F0] text-[#B83214] border-[#F9CFC4]',
  team: 'bg-[#191919] text-white border-[#191919]',
};

function StatusRow({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EBE9E4] bg-white px-3.5 py-2.5 text-[13px]">
      <span className="font-medium text-[#37352F]">{label}</span>
      <span className="inline-flex items-center gap-2 text-right">
        <span className="font-mono text-[12px] text-[#6F6D66]">{detail}</span>
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${
            ok ? 'bg-emerald-500' : 'bg-amber-400'
          }`}
          aria-label={ok ? 'Configured' : 'Not configured'}
        />
      </span>
    </div>
  );
}

export function AdminPortalClient({
  initialOverview,
  initialWorkspaces,
  initialDiagnostics,
  user,
}: AdminPortalClientProps) {
  const [overview, setOverview] =
    useState<PlatformAdminOverview>(initialOverview);
  const [workspaces, setWorkspaces] =
    useState<AdminWorkspaceSummary[]>(initialWorkspaces);
  const [diagnostics, setDiagnostics] =
    useState<PlatformAdminDiagnostics>(initialDiagnostics);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | WorkspacePlan>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [draftPlans, setDraftPlans] = useState<Record<string, WorkspacePlan>>(
    () =>
      Object.fromEntries(initialWorkspaces.map((w) => [w.id, w.plan]))
  );
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const refreshData = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        overview?: PlatformAdminOverview;
        workspaces?: AdminWorkspaceSummary[];
        diagnostics?: PlatformAdminDiagnostics;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Refresh failed (HTTP ${res.status})`);
      }
      if (data.overview) setOverview(data.overview);
      if (data.workspaces) {
        setWorkspaces(data.workspaces);
        setDraftPlans(
          Object.fromEntries(data.workspaces.map((w) => [w.id, w.plan]))
        );
      }
      if (data.diagnostics) setDiagnostics(data.diagnostics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh data');
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleSavePlan = async (ws: AdminWorkspaceSummary) => {
    const nextPlan = draftPlans[ws.id] ?? ws.plan;
    if (savingId) return;
    setSavingId(ws.id);
    setError(null);
    setSavedId(null);
    try {
      const res = await fetch(`/api/admin/workspaces/${ws.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: nextPlan }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Failed to update plan (HTTP ${res.status})`);
      }
      setSavedId(ws.id);
      await refreshData();
      setTimeout(() => setSavedId((curr) => (curr === ws.id ? null : curr)), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setSavingId(null);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
      };
      window.location.href = data.redirectUrl || '/admin';
    } catch {
      window.location.href = '/admin';
    }
  };

  const filteredWorkspaces = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspaces.filter((ws) => {
      if (planFilter !== 'all' && ws.effectivePlan !== planFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${ws.name} ${ws.slug} ${ws.ownerEmail ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [workspaces, search, planFilter]);

  const { counts } = overview;

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#191919]">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#EBE9E4] bg-white/95 px-5 backdrop-blur-sm sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 transition-opacity hover:opacity-80"
          >
            <BrandMark />
            <span className="text-sm font-semibold tracking-[-0.01em] text-[#191919]">
              Pergunta
            </span>
          </Link>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#F9CFC4] bg-[#FEF3F0] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#B83214]">
            <ShieldCheck className="h-3 w-3" />
            Admin
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-[13px]">
          <Link
            href="/dashboard"
            className="hidden items-center gap-1 rounded-md border border-[#EBE9E4] bg-white px-2.5 py-1.5 text-[#37352F] hover:bg-[#FAF9F7] sm:inline-flex"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <button
            type="button"
            onClick={() => void refreshData()}
            disabled={refreshing}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBE9E4] bg-white px-2.5 text-[12.5px] font-medium text-[#37352F] hover:bg-[#FAF9F7] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
          <span className="hidden font-mono text-[12px] text-[#6F6D66] md:inline">
            {user.email}
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            aria-label="Sign out"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#EBE9E4] bg-white px-2.5 text-[12.5px] text-[#6F6D66] hover:bg-[#FAF9F7] hover:text-[#191919] disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] space-y-8 px-5 py-8 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#EBE9E4] pb-5">
          <div>
            <h1 className="text-[26px] font-bold tracking-[-0.03em] text-[#191919]">
              Platform Admin Portal
            </h1>
            <p className="mt-1 text-[13.5px] text-[#6F6D66]">
              Overview metrics, system diagnostics, and manual workspace plan
              management. Admin accounts automatically receive Team access.
            </p>
          </div>
          <div className="font-mono text-[11.5px] text-[#9B9A97]">
            Updated {new Date(diagnostics.timestamp).toLocaleTimeString()}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700"
          >
            {error}
          </div>
        )}

        {/* Overview KPIs */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-[#EBE9E4] bg-white p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#6F6D66]">
              <Users className="h-3.5 w-3.5 text-[#E04826]" />
              Users
            </div>
            <div className="mt-2 text-[28px] font-bold tabular-nums tracking-[-0.02em]">
              {counts.users.toLocaleString()}
            </div>
          </div>

          <div className="rounded-xl border border-[#EBE9E4] bg-white p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#6F6D66]">
              <Layers className="h-3.5 w-3.5 text-[#E04826]" />
              Workspaces
            </div>
            <div className="mt-2 text-[28px] font-bold tabular-nums tracking-[-0.02em]">
              {counts.workspaces.toLocaleString()}
            </div>
            <div className="mt-1 text-[11.5px] text-[#787774]">
              {counts.plans.free} Free · {counts.plans.pro} Pro ·{' '}
              {counts.plans.team} Team
            </div>
          </div>

          <div className="rounded-xl border border-[#EBE9E4] bg-white p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#6F6D66]">
              <FileText className="h-3.5 w-3.5 text-[#E04826]" />
              Forms
            </div>
            <div className="mt-2 text-[28px] font-bold tabular-nums tracking-[-0.02em]">
              {counts.forms.toLocaleString()}
            </div>
          </div>

          <div className="rounded-xl border border-[#EBE9E4] bg-white p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#6F6D66]">
              <Activity className="h-3.5 w-3.5 text-[#E04826]" />
              Submissions (month)
            </div>
            <div className="mt-2 text-[28px] font-bold tabular-nums tracking-[-0.02em]">
              {counts.submissionsThisMonth.toLocaleString()}
            </div>
            <div className="mt-1 text-[11.5px] text-[#787774]">
              {counts.submissions.toLocaleString()} all time
            </div>
          </div>
        </section>

        {/* Health Diagnostics */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#E04826]" />
            <h2 className="text-[16px] font-semibold tracking-[-0.015em]">
              Health &amp; Diagnostics
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <StatusRow
              label="Database"
              ok={diagnostics.db.ok}
              detail={`${diagnostics.db.mode} · ${diagnostics.db.latencyMs}ms`}
            />
            <StatusRow
              label="Encryption key"
              ok={diagnostics.encryptionEnabled}
              detail={diagnostics.encryptionEnabled ? 'AES-256-GCM' : 'Unset'}
            />
            <StatusRow
              label="Cloudflare R2"
              ok={diagnostics.r2Configured}
              detail={diagnostics.r2Configured ? 'Connected' : 'Inline fallback'}
            />
            <StatusRow
              label="Transactional email"
              ok={diagnostics.emailProvider !== 'none'}
              detail={
                diagnostics.emailProvider === 'none'
                  ? 'Not configured'
                  : diagnostics.emailProvider
              }
            />
            <StatusRow
              label="Stripe Billing"
              ok={diagnostics.billingConfigured}
              detail={
                diagnostics.billingConfigured
                  ? 'Configured'
                  : `Missing ${diagnostics.missingBillingEnvVars.length}`
              }
            />
            <StatusRow
              label="Multi-tenant mode"
              ok={true}
              detail={diagnostics.multiTenant ? 'Cloud SaaS' : 'Self-hosted MIT'}
            />
            <StatusRow
              label="Cloudflare IP trust"
              ok={diagnostics.trustCloudflareIp}
              detail={diagnostics.trustCloudflareIp ? 'Enabled' : 'Disabled'}
            />
            <StatusRow
              label="Webhooks (24h fails)"
              ok={counts.webhookFailures24h === 0}
              detail={`${counts.webhookFailures24h} / ${counts.webhookDeliveriesTotal} total`}
            />
            <StatusRow
              label="Emails (24h fails)"
              ok={counts.emailFailures24h === 0}
              detail={`${counts.emailFailures24h} / ${counts.emailDeliveriesTotal} total`}
            />
          </div>
        </section>

        {/* Workspace & Plan Management */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em]">
              Workspaces &amp; Plans ({filteredWorkspaces.length})
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B9A97]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search workspace or email..."
                  className="h-8 w-56 rounded-md border border-[#EBE9E4] bg-white pl-8 pr-3 text-[12.5px] focus:border-[#E04826] focus:outline-none"
                />
              </div>

              <div className="inline-flex rounded-md border border-[#EBE9E4] bg-white p-0.5 text-[12px]">
                {(['all', 'free', 'pro', 'team'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setPlanFilter(tier)}
                    className={`rounded-[4px] px-2.5 py-1 font-medium capitalize transition-colors ${
                      planFilter === tier
                        ? 'bg-[#191919] text-white'
                        : 'text-[#6F6D66] hover:text-[#191919]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#EBE9E4] bg-white">
            <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7] text-[11.5px] font-medium text-[#6F6D66]">
                  <th className="px-4 py-2.5">Workspace</th>
                  <th className="px-4 py-2.5">Owner</th>
                  <th className="px-4 py-2.5 text-right">Forms</th>
                  <th className="px-4 py-2.5 text-right">Subs (mo / all)</th>
                  <th className="px-4 py-2.5 text-right">Members</th>
                  <th className="px-4 py-2.5">Effective Plan</th>
                  <th className="px-4 py-2.5 text-right">Set Plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE9E4]">
                {filteredWorkspaces.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-[13px] text-[#787774]"
                    >
                      No workspaces match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredWorkspaces.map((ws) => {
                    const draft = draftPlans[ws.id] ?? ws.plan;
                    const dirty = draft !== ws.plan;
                    return (
                      <tr key={ws.id} className="hover:bg-[#FAF9F7]/60">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#191919]">
                            {ws.name}
                          </div>
                          <div className="font-mono text-[11px] text-[#9B9A97]">
                            {ws.slug}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#37352F]">
                              {ws.ownerEmail || ws.ownerId}
                            </span>
                            {ws.ownerIsAdmin && (
                              <span className="rounded bg-[#FEF3F0] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#B83214]">
                                Admin
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#37352F]">
                          {ws.formsCount}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#37352F]">
                          {ws.submissionsThisMonth} / {ws.totalSubmissions}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#37352F]">
                          {ws.membersCount}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${PLAN_BADGE[ws.effectivePlan]}`}
                            >
                              {ws.effectivePlan}
                            </span>
                            {ws.subscriptionStatus && (
                              <span className="font-mono text-[10.5px] capitalize text-[#787774]">
                                {ws.subscriptionStatus.replace('_', ' ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <select
                              aria-label={`Plan for ${ws.name}`}
                              value={draft}
                              onChange={(e) =>
                                setDraftPlans((prev) => ({
                                  ...prev,
                                  [ws.id]: e.target.value as WorkspacePlan,
                                }))
                              }
                              className="h-7 rounded border border-[#DCDAD3] bg-white px-2 text-[12px] text-[#191919] focus:border-[#E04826] focus:outline-none"
                            >
                              <option value="free">Free</option>
                              <option value="pro">Pro</option>
                              <option value="team">Team</option>
                            </select>
                            <button
                              type="button"
                              disabled={!dirty || savingId === ws.id}
                              onClick={() => void handleSavePlan(ws)}
                              className="inline-flex h-7 items-center gap-1 rounded bg-[#191919] px-2.5 text-[11.5px] font-medium text-white hover:bg-[#2F2F2F] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {savingId === ws.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : savedId === ws.id ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Saved
                                </>
                              ) : (
                                'Apply'
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
