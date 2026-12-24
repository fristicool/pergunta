'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CreditCard,
  FileText,
  Home,
  KeyRound,
  LayoutTemplate,
  Loader2,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { FORM_TEMPLATES } from '@/lib/templates';
import type {
  FormWithCount,
  PublicAuthUser,
  WorkspacePlan,
  WorkspaceRecord,
} from '@/lib/types';
import { BrandMark } from '@/components/marketing/BrandMark';
import { ApiTokensPanel } from './ApiTokensPanel';
import { BillingPanel } from './BillingPanel';
import { FormRow } from './FormRow';
import { PaymentSettingsPanel } from './PaymentSettingsPanel';
import { SubmissionsDrawer } from './SubmissionsDrawer';
import { TeamPanel } from './TeamPanel';
import { TemplatesGallery } from './TemplatesGallery';

export type DashboardView =
  | 'forms'
  | 'templates'
  | 'payments'
  | 'team'
  | 'billing'
  | 'tokens';

interface DashboardClientProps {
  initialForms: FormWithCount[];
  initialWorkspaces?: WorkspaceRecord[];
  initialView?: DashboardView;
  initialWorkspaceId?: string;
  billingNotice?: 'success' | 'canceled' | null;
  highlightedPlan?: WorkspacePlan | null;
  isPlatformAdmin?: boolean;
  user?: PublicAuthUser | null;
}

export function DashboardClient({
  initialForms,
  initialWorkspaces = [],
  initialView = 'forms',
  initialWorkspaceId,
  billingNotice = null,
  highlightedPlan = null,
  isPlatformAdmin = false,
  user = null,
}: DashboardClientProps) {
  const router = useRouter();
  const [forms, setForms] = useState<FormWithCount[]>(initialForms);
  const [workspaces, setWorkspaces] =
    useState<WorkspaceRecord[]>(initialWorkspaces);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('all');
  const [activeView, setActiveView] = useState<DashboardView>(initialView);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [creating, setCreating] = useState(false);
  const [creatingTemplateId, setCreatingTemplateId] = useState<string | null>(
    null
  );
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [activeDrawerFormId, setActiveDrawerFormId] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const activeDrawerForm =
    forms.find((f) => f.id === activeDrawerFormId) ?? null;

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredForms = useMemo(() => {
    const byWorkspace =
      selectedWorkspaceId === 'all'
        ? forms
        : forms.filter((f) => f.workspaceId === selectedWorkspaceId);
    if (!trimmedQuery) return byWorkspace;
    return byWorkspace.filter(
      (form) =>
        form.title.toLowerCase().includes(trimmedQuery) ||
        form.slug.toLowerCase().includes(trimmedQuery)
    );
  }, [forms, selectedWorkspaceId, trimmedQuery]);

  const activeWorkspaceIdForCreate =
    selectedWorkspaceId !== 'all' ? selectedWorkspaceId : undefined;

  const handleCreateForm = async () => {
    if (creating || creatingTemplateId) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          activeWorkspaceIdForCreate
            ? { workspaceId: activeWorkspaceIdForCreate }
            : {}
        ),
      });
      const data = await res.json();
      if (!res.ok || !data?.form?.id) {
        throw new Error(data?.error || 'Failed to create form');
      }
      router.push(`/builder/${data.form.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create form');
      setCreating(false);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    if (creating || creatingTemplateId) return;
    setCreatingTemplateId(templateId);
    setError(null);
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId,
          ...(activeWorkspaceIdForCreate
            ? { workspaceId: activeWorkspaceIdForCreate }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.form?.id) {
        throw new Error(data?.error || 'Failed to create form from template');
      }
      router.push(`/builder/${data.form.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create form from template'
      );
      setCreatingTemplateId(null);
    }
  };

  const handleDuplicateForm = async (formId: string) => {
    if (duplicatingId) return;
    setDuplicatingId(formId);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${formId}/duplicate`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data?.form?.id) {
        throw new Error(data?.error || 'Failed to duplicate form');
      }
      const duplicated: FormWithCount = {
        ...data.form,
        submissionCount: 0,
      };
      setForms((prev) => [duplicated, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate form');
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDeleteForm = async (formId: string) => {
    if (deletingId) return;
    setDeletingId(formId);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${formId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to delete form');
      }
      setForms((prev) => prev.filter((item) => item.id !== formId));
      setConfirmDeleteId(null);
      if (activeDrawerFormId === formId) {
        setActiveDrawerFormId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete form');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSubmissionsLoaded = useCallback(
    (formId: string, count: number) => {
      setForms((prev) => {
        const target = prev.find((item) => item.id === formId);
        if (!target || target.submissionCount === count) {
          return prev;
        }
        return prev.map((item) =>
          item.id === formId ? { ...item, submissionCount: count } : item
        );
      });
    },
    []
  );

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    if (value.trim().length > 0 && activeView !== 'forms') {
      setActiveView('forms');
    }
  };

  const selectView = (view: DashboardView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Compact Workspace Header */}
      <div className="flex h-12 shrink-0 items-center justify-between px-3.5">
        <button
          type="button"
          onClick={() => selectView('forms')}
          className="flex cursor-pointer items-center gap-2 rounded-md py-1 text-left transition-opacity hover:opacity-85"
        >
          <BrandMark />
          <span className="text-sm font-semibold tracking-[-0.01em] text-[#37352F]">
            Pergunta
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#787774] hover:bg-[#EFEFEE] hover:text-[#37352F] md:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action & Search */}
      <div className="space-y-2 px-3 pb-3 pt-1">
        <button
          type="button"
          onClick={handleCreateForm}
          disabled={creating || creatingTemplateId !== null}
          className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {creating ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Creating…</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5 stroke-[2.25]" />
              <span>Create form</span>
            </>
          )}
        </button>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B9A97]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search forms..."
            aria-label="Search forms"
            className="h-8 w-full rounded-md bg-[#F3F3F1] pl-8 pr-7 text-[13px] text-[#37352F] placeholder:text-[#9B9A97] transition-colors focus:bg-[#EFEFEE] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[#9B9A97] hover:text-[#37352F]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Workspace navigation" className="space-y-0.5 px-2">
        <button
          type="button"
          onClick={() => selectView('forms')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'forms'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Home className="h-3.5 w-3.5 shrink-0" />
            <span>My Forms</span>
          </span>
          <span className="text-[12px] tabular-nums text-[#9B9A97]">
            {forms.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectView('templates')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'templates'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
            <span>Templates</span>
          </span>
          <span className="text-[12px] tabular-nums text-[#9B9A97]">
            {FORM_TEMPLATES.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectView('payments')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'payments'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <CreditCard className="h-3.5 w-3.5 shrink-0" />
            <span>Payments</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectView('team')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'team'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>Team</span>
          </span>
          <span className="text-[12px] tabular-nums text-[#9B9A97]">
            {workspaces.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectView('billing')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'billing'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Billing</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectView('tokens')}
          className={`flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-[13px] transition-colors ${
            activeView === 'tokens'
              ? 'bg-[#EFEFEE] font-medium text-[#37352F]'
              : 'text-[#787774] hover:bg-[#F3F3F1] hover:text-[#37352F]'
          }`}
        >
          <span className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>API Tokens</span>
          </span>
        </button>

        {isPlatformAdmin && (
          <Link
            href="/admin"
            onClick={() => setMobileMenuOpen(false)}
            className="mt-2 flex h-8 w-full items-center justify-between rounded-md border border-[#F9CFC4] bg-[#FEF3F0] px-2 text-[13px] font-medium text-[#B83214] transition-colors hover:bg-[#FCE6DF]"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Admin Portal</span>
            </span>
          </Link>
        )}
      </nav>

      {workspaces.length > 1 && (
        <div className="px-3 pt-3">
          <label
            htmlFor="sidebar-workspace-filter"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]"
          >
            Workspace
          </label>
          <select
            id="sidebar-workspace-filter"
            value={selectedWorkspaceId}
            onChange={(e) => {
              setSelectedWorkspaceId(e.target.value);
              if (activeView !== 'forms') setActiveView('forms');
            }}
            className="h-8 w-full rounded-md border border-[#EBEBEA] bg-white px-2 text-[12.5px] text-[#37352F] focus:border-[#191919] focus:outline-none"
          >
            <option value="all">All workspaces ({forms.length})</option>
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.role})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Hairline Divider + Quiet FORMS Quick-Nav */}
      <div className="mx-3 my-3 border-t border-[#EBEBEA]" />

      <div className="flex min-h-0 flex-1 flex-col px-2 pb-4">
        <div className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]">
          Forms
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto">
          {forms.length === 0 ? (
            <p className="px-2 py-1 text-[12px] text-[#9B9A97]">No forms yet</p>
          ) : (
            forms.map((form) => {
              const icon = form.theme?.icon?.trim();
              return (
                <Link
                  key={form.id}
                  href={`/builder/${form.id}`}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-[#37352F] transition-colors hover:bg-[#EFEFEE]"
                  title={form.title}
                >
                  {icon ? (
                    <span
                      className="w-4 shrink-0 text-center text-[13px] leading-none"
                      aria-hidden="true"
                    >
                      {icon}
                    </span>
                  ) : (
                    <FileText
                      className="h-3.5 w-3.5 shrink-0 text-[#9B9A97]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">{form.title}</span>
                </Link>
              );
            })
          )}
        </div>
      </div>

      {user && (
        <div className="border-t border-[#EBEBEA] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {user.picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.picture}
                  alt={user.name || user.email || 'Account avatar'}
                  className="h-6 w-6 shrink-0 rounded-full border border-[#EBEBEA] object-cover"
                />
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EFEFEE] text-[11px] font-semibold text-[#37352F]">
                  {(user.name || user.email || 'U').slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-[#37352F]">
                  {user.name || user.email || 'Signed in'}
                </div>
                {user.name && user.email && (
                  <div className="truncate text-[11px] text-[#9B9A97]">
                    {user.email}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={loggingOut}
              onClick={async () => {
                if (loggingOut) return;
                setLoggingOut(true);
                let redirectUrl = '/dashboard';
                try {
                  const res = await fetch('/api/auth/logout', {
                    method: 'POST',
                    credentials: 'same-origin',
                  });
                  const data = (await res.json().catch(() => ({}))) as {
                    redirectUrl?: string;
                  };
                  if (typeof data.redirectUrl === 'string' && data.redirectUrl) {
                    redirectUrl = data.redirectUrl;
                  }
                } catch {
                  // Ignore and redirect cleanly
                }
                window.location.assign(redirectUrl);
              }}
              title="Log out"
              aria-label="Log out"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#787774] transition-colors hover:bg-[#EFEFEE] hover:text-[#37352F] disabled:opacity-50"
            >
              {loggingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-white md:flex-row">
      {/* Mobile Header Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-4 md:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#37352F] hover:bg-[#EFEFEE]"
            aria-label="Open workspace sidebar"
          >
            <Menu className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => selectView('forms')}
            className="flex items-center gap-2"
          >
            <BrandMark />
            <span className="text-sm font-semibold text-[#37352F]">
              Pergunta
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleCreateForm}
          disabled={creating || creatingTemplateId !== null}
          className="inline-flex h-7 items-center gap-1 rounded-md bg-[#191919] px-2.5 text-[12px] font-medium text-white hover:bg-[#2F2F2F] disabled:opacity-60"
        >
          {creating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          <span>Create</span>
        </button>
      </div>

      {/* Mobile Collapsible Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/20"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-[240px] shrink-0 border-r border-[#EBEBEA] bg-[#FBFBFB]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Fixed Left Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 border-r border-[#EBEBEA] bg-[#FBFBFB] md:block">
        {sidebarContent}
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 bg-white pb-24">
        {error && (
          <div className="mx-auto max-w-[880px] px-6 pt-6 sm:px-8">
            <div className="flex items-center justify-between gap-3 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-3.5 py-2.5 text-[13px] text-[#D44C47]">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="cursor-pointer text-[12px] font-medium underline underline-offset-2 hover:opacity-80"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {activeView === 'templates' ? (
          <TemplatesGallery
            creatingTemplateId={creatingTemplateId}
            onUseTemplate={handleUseTemplate}
          />
        ) : activeView === 'payments' ? (
          <PaymentSettingsPanel initialWorkspaces={workspaces} />
        ) : activeView === 'team' ? (
          <TeamPanel
            initialWorkspaces={workspaces}
            onWorkspacesChange={setWorkspaces}
          />
        ) : activeView === 'billing' ? (
          <BillingPanel
            initialWorkspaces={workspaces}
            initialWorkspaceId={initialWorkspaceId}
            billingNotice={billingNotice}
            highlightedPlan={highlightedPlan}
          />
        ) : activeView === 'tokens' ? (
          <ApiTokensPanel />
        ) : (
          <div className="mx-auto max-w-[880px] px-6 py-10 sm:px-8">
            {/* Clean Page Header */}
            <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#EFEFEE] pb-5">
              <div className="flex items-baseline gap-3">
                <h1 className="text-[24px] font-bold leading-tight tracking-[-0.025em] text-[#37352F]">
                  My Forms
                </h1>
                {trimmedQuery && (
                  <span className="text-[13px] text-[#9B9A97]">
                    {filteredForms.length}{' '}
                    {filteredForms.length === 1 ? 'result' : 'results'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4 text-[13px]">
                <button
                  type="button"
                  onClick={handleCreateForm}
                  disabled={creating || creatingTemplateId !== null}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#37352F] transition-colors hover:text-[#191919] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New form</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('templates')}
                  className="cursor-pointer text-[#787774] transition-colors hover:text-[#37352F]"
                >
                  Browse templates
                </button>
              </div>
            </header>

            {/* Empty States vs Borderless Rows */}
            {forms.length === 0 ? (
              <section className="flex flex-col items-center justify-center py-24 text-center">
                <FileText className="h-6 w-6 stroke-[1.5] text-[#9B9A97]" />
                <h2 className="mt-3.5 text-[15px] font-semibold text-[#37352F]">
                  No forms yet
                </h2>
                <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[#787774]">
                  Create a blank form or start from a scriptable template with
                  live formulas and server hooks.
                </p>
                <div className="mt-6 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCreateForm}
                    disabled={creating || creatingTemplateId !== null}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[#191919] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F] disabled:opacity-60"
                  >
                    {creating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Creating…</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create form</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('templates')}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[#EBEBEA] bg-white px-3.5 text-[13px] font-medium text-[#37352F] transition-colors hover:bg-[#F7F7F5]"
                  >
                    Browse templates
                  </button>
                </div>
              </section>
            ) : filteredForms.length === 0 ? (
              <section className="flex flex-col items-center justify-center py-20 text-center">
                <Search className="h-5 w-5 text-[#9B9A97]" />
                <h2 className="mt-3 text-[14px] font-medium text-[#37352F]">
                  No forms matching &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-3 cursor-pointer text-[13px] text-[#787774] underline underline-offset-4 transition-colors hover:text-[#37352F]"
                >
                  Clear search
                </button>
              </section>
            ) : (
              <div role="list" aria-label="Forms list">
                {filteredForms.map((form) => (
                  <div key={form.id} role="listitem">
                    <FormRow
                      form={form}
                      isConfirmingDelete={confirmDeleteId === form.id}
                      isDeleting={deletingId === form.id}
                      isDuplicating={duplicatingId === form.id}
                      onOpenResponses={(id) => setActiveDrawerFormId(id)}
                      onDuplicate={handleDuplicateForm}
                      onRequestDelete={(id) => setConfirmDeleteId(id)}
                      onConfirmDelete={handleDeleteForm}
                      onCancelDelete={() => setConfirmDeleteId(null)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Submissions Drawer */}
      <SubmissionsDrawer
        form={activeDrawerForm}
        onClose={() => setActiveDrawerFormId(null)}
        onSubmissionsLoaded={handleSubmissionsLoaded}
      />
    </div>
  );
}
