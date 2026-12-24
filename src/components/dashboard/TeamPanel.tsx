'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import type {
  WorkspaceMemberRecord,
  WorkspaceRecord,
  WorkspaceRole,
} from '@/lib/types';

interface TeamPanelProps {
  initialWorkspaces: WorkspaceRecord[];
  onWorkspacesChange?: (next: WorkspaceRecord[]) => void;
}

export function TeamPanel({
  initialWorkspaces,
  onWorkspacesChange,
}: TeamPanelProps) {
  const [workspaces, setWorkspaces] =
    useState<WorkspaceRecord[]>(initialWorkspaces);
  const [selectedId, setSelectedId] = useState<string>(
    initialWorkspaces[0]?.id ?? ''
  );
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('editor');
  const [inviting, setInviting] = useState(false);
  const [hostEmailConfigured, setHostEmailConfigured] = useState(true);
  const [multiTenant, setMultiTenant] = useState(false);
  const [teamRbacEnabled, setTeamRbacEnabled] = useState(true);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCopyInviteLink = async (member: WorkspaceMemberRecord) => {
    if (!member.inviteToken || typeof window === 'undefined') return;
    const url = `${window.location.origin}/dashboard?invite=${encodeURIComponent(member.inviteToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(member.id);
      setTimeout(() => setCopiedInviteId(null), 2000);
    } catch {
      setError(`Copy this invite link manually: ${url}`);
    }
  };

  const activeWorkspace =
    workspaces.find((w) => w.id === selectedId) ?? workspaces[0] ?? null;
  const isAdmin = activeWorkspace?.role === 'admin';

  const loadMembers = useCallback(async (wsId: string) => {
    if (!wsId) return;
    setLoadingMembers(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${wsId}/members`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        members?: WorkspaceMemberRecord[];
        hostEmailConfigured?: boolean;
        multiTenant?: boolean;
        teamRbacEnabled?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || `Failed to load members (HTTP ${res.status})`);
      } else {
        setMembers(Array.isArray(data.members) ? data.members : []);
        if (typeof data.hostEmailConfigured === 'boolean') {
          setHostEmailConfigured(data.hostEmailConfigured);
        }
        if (typeof data.multiTenant === 'boolean') {
          setMultiTenant(data.multiTenant);
        }
        if (typeof data.teamRbacEnabled === 'boolean') {
          setTeamRbacEnabled(data.teamRbacEnabled);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) {
      void loadMembers(activeWorkspace.id);
    }
  }, [activeWorkspace?.id, loadMembers]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWorkspaceName.trim();
    if (!name || creatingWs) return;
    setCreatingWs(true);
    setError(null);
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        workspace?: WorkspaceRecord;
        error?: string;
      };
      if (!res.ok || !data.workspace) {
        setError(data.error || 'Failed to create workspace');
      } else {
        setWorkspaces((prev) => {
          const next = [...prev, data.workspace!];
          onWorkspacesChange?.(next);
          return next;
        });
        setSelectedId(data.workspace.id);
        setNewWorkspaceName('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setCreatingWs(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !inviteEmail.trim() || inviting) return;
    setInviting(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${activeWorkspace.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        member?: WorkspaceMemberRecord;
        error?: string;
      };
      if (!res.ok || !data.member) {
        setError(data.error || 'Failed to invite member');
      } else {
        setInviteEmail('');
        void loadMembers(activeWorkspace.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: WorkspaceRole) => {
    if (!activeWorkspace) return;
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${activeWorkspace.id}/members`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId, role }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Failed to update role');
        return;
      }
      setMembers((prev) =>
        prev.map((m) => (m.id === memberId ? { ...m, role } : m))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    }
  };

  const handleRemove = async (memberId: string) => {
    if (!activeWorkspace) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${activeWorkspace.id}/members?memberId=${encodeURIComponent(memberId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Failed to remove member');
        return;
      }
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    }
  };

  return (
    <div className="mx-auto max-w-[880px] space-y-8 px-6 py-10 sm:px-8">
      <header className="space-y-1 border-b border-[#EFEFEE] pb-5">
        <h1 className="inline-flex items-center gap-2 text-[24px] font-bold tracking-[-0.025em] text-[#191919]">
          <Users className="h-5 w-5 text-[#E04826]" />
          Team &amp; Roles
        </h1>
        <p className="text-[13.5px] text-[#6F6D66]">
          Separate ops editing from engineering logic: <strong>Editors</strong>{' '}
          update copy, blocks, themes, and emails; <strong>Developers</strong>{' '}
          own scripts, domains, secrets, and KV; <strong>Admins</strong> manage
          team members.
        </p>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
          {error}
        </div>
      )}

      {!hostEmailConfigured && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Manual invite links:</strong> No SMTP/Resend provider is
            configured, so invite emails are not sent automatically. Share the
            signed <strong>Copy invite link</strong> for any pending member, or
            verify their email address before they join.
          </div>
        </div>
      )}

      {multiTenant && !teamRbacEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F9CFC4] bg-[#FEF3F0] px-3.5 py-2.5 text-[13px] text-[#7A271A]">
          <span>
            Inviting team members &amp; Ops/Dev RBAC require the{' '}
            <strong>Team</strong> plan (€79/mo).
          </span>
          <a
            href="/dashboard?view=billing&plan=team"
            className="font-semibold text-[#E04826] hover:underline"
          >
            Upgrade in Billing →
          </a>
        </div>
      )}

      {/* Workspace selector + creator */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {workspaces.map((ws) => (
            <button
              key={ws.id}
              type="button"
              onClick={() => setSelectedId(ws.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                ws.id === activeWorkspace?.id
                  ? 'border-[#191919] bg-[#191919] text-white'
                  : 'border-[#EBE9E4] bg-white text-[#191919] hover:border-[#D3D0C8]'
              }`}
            >
              <span>{ws.name}</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                  ws.id === activeWorkspace?.id
                    ? 'bg-white/20 text-white'
                    : 'bg-[#FAF9F7] text-[#6F6D66]'
                }`}
              >
                {ws.role}
              </span>
            </button>
          ))}
        </div>

        <form onSubmit={handleCreateWorkspace} className="flex items-center gap-2">
          <input
            type="text"
            value={newWorkspaceName}
            onChange={(e) => setNewWorkspaceName(e.target.value)}
            placeholder="New team workspace..."
            className="h-8 rounded-md border border-[#EBE9E4] bg-white px-2.5 text-[12.5px] focus:border-[#E04826] focus:outline-none"
          />
          <button
            type="submit"
            disabled={creatingWs || !newWorkspaceName.trim()}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#EBE9E4] bg-white px-2.5 text-[12.5px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Create
          </button>
        </form>
      </div>

      {/* Invite Form (Admin only) */}
      {isAdmin && activeWorkspace && (
        <form
          onSubmit={handleInvite}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-[#EBE9E4] bg-white p-4"
        >
          <div className="min-w-[220px] flex-1 space-y-1">
            <label className="block text-[12px] font-medium text-[#191919]">
              Invite teammate by email
            </label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="marketing@company.eu"
              className="h-9 w-full rounded-lg border border-[#EBE9E4] px-3 text-[13px] focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12px] font-medium text-[#191919]">
              Role
            </label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
              className="h-9 rounded-lg border border-[#EBE9E4] bg-white px-3 text-[13px] focus:border-[#E04826] focus:outline-none"
            >
              <option value="editor">Editor (Blocks &amp; Copy only)</option>
              <option value="developer">Developer (Full scripts &amp; secrets)</option>
              <option value="admin">Admin (Members &amp; settings)</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={inviting}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E04826] px-4 text-[13px] font-semibold text-white hover:bg-[#C53B1B] disabled:opacity-50"
          >
            {inviting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <UserPlus className="h-3.5 w-3.5" />
            )}
            Add member
          </button>
        </form>
      )}

      {/* Members List */}
      <div className="overflow-hidden rounded-xl border border-[#EBE9E4] bg-white">
        {loadingMembers ? (
          <div className="flex items-center justify-center py-10 text-[13px] text-[#6F6D66]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading members...
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7] text-[11.5px] font-medium text-[#6F6D66]">
                <th className="px-4 py-2.5">Email</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBE9E4]">
              {members.map((m) => {
                const isOwner = activeWorkspace?.ownerId === m.userId;
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-3 text-[#191919]">
                      {m.email}
                      {isOwner && (
                        <span className="ml-2 rounded bg-[#FAF9F7] px-1.5 py-0.5 text-[10.5px] font-medium text-[#6F6D66]">
                          Owner
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isAdmin && !isOwner ? (
                        <select
                          value={m.role}
                          onChange={(e) =>
                            void handleRoleChange(
                              m.id,
                              e.target.value as WorkspaceRole
                            )
                          }
                          className="rounded border border-[#EBE9E4] bg-white px-2 py-1 text-[12px]"
                        >
                          <option value="editor">Editor</option>
                          <option value="developer">Developer</option>
                          <option value="admin">Admin</option>
                        </select>
                      ) : (
                        <span className="rounded-full bg-[#FAF9F7] px-2 py-0.5 font-mono text-[11.5px] capitalize text-[#6F6D66]">
                          {m.role}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {isAdmin && !m.userId && m.inviteToken && (
                          <button
                            type="button"
                            onClick={() => void handleCopyInviteLink(m)}
                            className="inline-flex items-center gap-1 rounded border border-[#EBE9E4] bg-[#FAF9F7] px-2 py-1 text-[11.5px] font-medium text-[#37352F] hover:bg-[#EFEFEE]"
                          >
                            {copiedInviteId === m.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy invite link
                              </>
                            )}
                          </button>
                        )}
                        {isAdmin && !isOwner && (
                          <button
                            type="button"
                            onClick={() => void handleRemove(m.id)}
                            aria-label={`Remove ${m.email}`}
                            className="rounded p-1 text-[#9B9A97] hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
