import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as adminOverviewRoute } from '@/app/api/admin/overview/route';
import { PATCH as adminUpdateWorkspaceRoute } from '@/app/api/admin/workspaces/[id]/route';
import { GET as getBillingRoute } from '@/app/api/workspaces/[id]/billing/route';
import { POST as inviteMemberRoute } from '@/app/api/workspaces/[id]/members/route';
import { POST as createWorkspaceRoute } from '@/app/api/workspaces/route';
import { ensureSeeded } from '@/db';
import { updateWorkspaceBilling } from '@/db/queries';
import { workspaces } from '@/db/schema';
import { setTestAuthSession } from '@/lib/auth';

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = ['PERGUNTA_ADMIN_EMAILS', 'PERGUNTA_MULTI_TENANT'];
const createdWorkspaceIds: string[] = [];

function jsonReq(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.PERGUNTA_ADMIN_EMAILS = 'admin@pergunta.eu, ops@pergunta.eu';
  process.env.PERGUNTA_MULTI_TENANT = 'true';
});

afterEach(async () => {
  setTestAuthSession(undefined);
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  const db = await ensureSeeded();
  while (createdWorkspaceIds.length > 0) {
    await db
      .delete(workspaces)
      .where(eq(workspaces.id, createdWorkspaceIds.pop()!));
  }
});

describe('Platform Admin Portal & automatic Team access', () => {
  it('enforces 401/403 on admin routes, returns overview/diagnostics, and updates workspace plans', async () => {
    const adminUser = {
      sub: `platform-admin-${Date.now()}`,
      name: 'Platform Admin',
      email: 'Admin@Pergunta.eu',
      emailVerified: true,
    };
    const regularUser = {
      sub: `regular-user-${Date.now()}`,
      name: 'Regular User',
      email: 'customer@example.eu',
      emailVerified: true,
    };

    // Regular user creates a Free workspace
    setTestAuthSession(regularUser);
    const userWsRes = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', {
        name: 'Customer Free WS',
      })
    );
    expect(userWsRes.status).toBe(201);
    const { workspace: customerWs } = await userWsRes.json();
    createdWorkspaceIds.push(customerWs.id);

    // 1. Unauthenticated -> 401
    setTestAuthSession(null);
    expect(
      (
        await adminOverviewRoute(
          new Request('http://localhost/api/admin/overview')
        )
      ).status
    ).toBe(401);
    expect(
      (
        await adminUpdateWorkspaceRoute(
          jsonReq(
            `http://localhost/api/admin/workspaces/${customerWs.id}`,
            'PATCH',
            { plan: 'pro' }
          ),
          { params: Promise.resolve({ id: customerWs.id }) }
        )
      ).status
    ).toBe(401);

    // 2. Non-admin -> 403
    setTestAuthSession(regularUser);
    expect(
      (
        await adminOverviewRoute(
          new Request('http://localhost/api/admin/overview')
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminUpdateWorkspaceRoute(
          jsonReq(
            `http://localhost/api/admin/workspaces/${customerWs.id}`,
            'PATCH',
            { plan: 'team' }
          ),
          { params: Promise.resolve({ id: customerWs.id }) }
        )
      ).status
    ).toBe(403);

    // 3. Admin (case-insensitive email match) -> 200 overview & search filter
    setTestAuthSession(adminUser);
    const overviewRes = await adminOverviewRoute(
      new Request('http://localhost/api/admin/overview?q=Customer%20Free')
    );
    expect(overviewRes.status).toBe(200);
    const overviewData = await overviewRes.json();
    expect(overviewData.diagnostics.db.ok).toBe(true);
    expect(overviewData.diagnostics.multiTenant).toBe(true);
    expect(overviewData.overview.counts.workspaces).toBeGreaterThanOrEqual(1);
    expect(
      overviewData.workspaces.some(
        (w: { id: string; effectivePlan: string }) =>
          w.id === customerWs.id && w.effectivePlan === 'free'
      )
    ).toBe(true);

    // 4. Admin upgrades customer workspace to pro, then team, then back to free
    for (const targetPlan of ['pro', 'team', 'free'] as const) {
      const patchRes = await adminUpdateWorkspaceRoute(
        jsonReq(
          `http://localhost/api/admin/workspaces/${customerWs.id}`,
          'PATCH',
          { plan: targetPlan }
        ),
        { params: Promise.resolve({ id: customerWs.id }) }
      );
      expect(patchRes.status).toBe(200);
      const patchData = await patchRes.json();
      expect(patchData.workspace.plan).toBe(targetPlan);
      expect(patchData.workspace.subscriptionStatus).toBeNull();
    }
  });

  it('automatically grants Team plan entitlements to admin-owned workspaces in multi-tenant mode', async () => {
    const adminUser = {
      sub: `auto-team-admin-${Date.now()}`,
      name: 'Founder',
      email: 'ops@pergunta.eu',
      emailVerified: true,
    };
    setTestAuthSession(adminUser);

    // First workspace created by admin starts on team
    const ws1Res = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', {
        name: 'Admin Primary WS',
      })
    );
    expect(ws1Res.status).toBe(201);
    const { workspace: ws1 } = await ws1Res.json();
    createdWorkspaceIds.push(ws1.id);
    expect(ws1.plan).toBe('team');

    // Even if DB row is explicitly set to free/canceled, admin owner still gets effective team access
    await updateWorkspaceBilling(ws1.id, {
      plan: 'free',
      subscriptionStatus: 'canceled',
    });

    const billingRes = await getBillingRoute(
      new Request(`http://localhost/api/workspaces/${ws1.id}/billing`),
      { params: Promise.resolve({ id: ws1.id }) }
    );
    expect(billingRes.status).toBe(200);
    const billingSnap = await billingRes.json();
    expect(billingSnap.effectivePlan).toBe('team');
    expect(billingSnap.entitlements).toMatchObject({
      hideBranding: true,
      payments: true,
      emails: true,
      publishAndAnalytics: true,
      teamRbac: true,
    });

    // Admin can invite team members (201 instead of 402)
    const inviteRes = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${ws1.id}/members`, 'POST', {
        email: 'teammate@pergunta.eu',
        role: 'developer',
      }),
      { params: Promise.resolve({ id: ws1.id }) }
    );
    expect(inviteRes.status).toBe(201);

    // Admin can create additional workspaces (no 402 limit)
    const ws2Res = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', {
        name: 'Admin Second WS',
      })
    );
    expect(ws2Res.status).toBe(201);
    const { workspace: ws2 } = await ws2Res.json();
    createdWorkspaceIds.push(ws2.id);
  });
});
