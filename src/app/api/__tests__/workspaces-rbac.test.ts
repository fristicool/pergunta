import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as dryRunRoute } from '@/app/api/forms/[id]/dry-run/route';
import { PUT as putKvRoute } from '@/app/api/forms/[id]/kv/route';
import {
  DELETE as deleteFormRoute,
  GET as getFormRoute,
  PATCH as patchFormRoute,
} from '@/app/api/forms/[id]/route';
import { GET as listFormsRoute, POST as createFormRoute } from '@/app/api/forms/route';
import { POST as inviteMemberRoute } from '@/app/api/workspaces/[id]/members/route';
import { POST as acceptInviteRoute } from '@/app/api/workspaces/invites/accept/route';
import {
  GET as listWorkspacesRoute,
  POST as createWorkspaceRoute,
} from '@/app/api/workspaces/route';
import { ensureSeeded } from '@/db';
import { deleteForm } from '@/db/queries';
import { user as authUsers } from '@/db/schema';
import { setTestAuthSession } from '@/lib/auth';
import { findBrokenScriptKeyReferences } from '@/lib/rbac';

const createdFormIds: string[] = [];

afterEach(async () => {
  setTestAuthSession(undefined);
  while (createdFormIds.length > 0) {
    const id = createdFormIds.pop()!;
    await deleteForm(id);
  }
});

function jsonReq(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Team Workspaces & Ops/Dev RBAC', () => {
  it('enforces Editor vs Developer vs Admin permissions across forms, scripts, secrets, KV, and members', async () => {
    const adminUser = {
      sub: 'rbac-admin-1',
      name: 'Admin Alice',
      email: 'alice@team.eu',
    };
    const editorUser = {
      sub: 'rbac-editor-1',
      name: 'Editor Eva',
      email: 'eva@team.eu',
      emailVerified: true,
    };
    const devUser = {
      sub: 'rbac-dev-1',
      name: 'Dev Dan',
      email: 'dan@team.eu',
      emailVerified: true,
    };
    const outsiderUser = {
      sub: 'rbac-outsider-1',
      name: 'Outsider',
      email: 'outsider@other.eu',
    };

    // 1. Admin creates team workspace & invites Editor + Developer by email
    setTestAuthSession(adminUser);
    const wsRes = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', { name: 'EU Growth Team' })
    );
    expect(wsRes.status).toBe(201);
    const { workspace } = await wsRes.json();

    const invEditor = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: editorUser.email,
        role: 'editor',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(invEditor.status).toBe(201);

    const invDev = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: devUser.email,
        role: 'developer',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(invDev.status).toBe(201);

    // 2. Admin creates form with secrets in team workspace
    const formRes = await createFormRoute(
      jsonReq('http://localhost/api/forms', 'POST', {
        title: 'Shared Team Form',
        workspaceId: workspace.id,
        clientScript: 'function onChange(k, v, form) {}',
        serverScript: 'function onSubmit() { return { ok: true }; }',
        scriptConfig: {
          allowedDomains: ['api.example.com'],
          secrets: { API_TOKEN: 'super-secret-token' },
        },
      })
    );
    expect(formRes.status).toBe(201);
    const { form } = await formRes.json();
    createdFormIds.push(form.id);

    // 3. Outsider is blocked (403)
    setTestAuthSession(outsiderUser);
    const outsiderGet = await getFormRoute(
      new Request(`http://localhost/api/forms/${form.id}`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(outsiderGet.status).toBe(403);

    // 4. Editor sees form in list, secrets are stripped, copy edits allowed, script/KV/delete/invite blocked
    setTestAuthSession(editorUser);
    const editorList = await (await listFormsRoute()).json();
    expect(editorList.forms.some((f: { id: string }) => f.id === form.id)).toBe(true);

    const editorGetRes = await getFormRoute(
      new Request(`http://localhost/api/forms/${form.id}`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorGetRes.status).toBe(200);
    const editorGet = await editorGetRes.json();
    expect(editorGet.form.scriptConfig.secrets).toEqual({});

    const editorCopyPatch = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        title: 'Updated Ops Copy',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorCopyPatch.status).toBe(200);

    const editorScriptPatch = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        serverScript: 'function onSubmit() { return { hacked: true }; }',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorScriptPatch.status).toBe(403);

    const editorSecretsPatch = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        scriptConfig: { allowedDomains: ['evil.example'], secrets: {} },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorSecretsPatch.status).toBe(403);

    const editorKv = await putKvRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/kv`, 'PUT', {
        key: 'k',
        value: 1,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorKv.status).toBe(403);

    const editorDryRun = await dryRunRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/dry-run`, 'POST', {
        values: {},
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorDryRun.status).toBe(403);

    const editorDelete = await deleteFormRoute(
      new Request(`http://localhost/api/forms/${form.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(editorDelete.status).toBe(403);

    const editorInvite = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: 'x@y.eu',
        role: 'admin',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(editorInvite.status).toBe(403);

    // 5. Developer can edit scripts, secrets, and KV, but cannot manage workspace members
    setTestAuthSession(devUser);
    const devPatch = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        serverScript: 'function onSubmit() { return { byDev: true }; }',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(devPatch.status).toBe(200);

    const devKv = await putKvRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/kv`, 'PUT', {
        key: 'dev_flag',
        value: true,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(devKv.status).toBe(200);

    const devInvite = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: 'z@y.eu',
        role: 'editor',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(devInvite.status).toBe(403);
  });

  it('blocks unverified invite hijacking, allows verified auto-claim, and accepts invites via signed token', async () => {
    const owner = {
      sub: 'direct-owner-1',
      name: 'Owner',
      email: 'owner@direct.eu',
      emailVerified: false,
    };
    const existingUserId = `direct-existing-${Date.now()}`;
    const existingMixedEmail = `Existing.User.${Date.now()}@Direct.EU`;
    const pendingEmail = `pending.user.${Date.now()}@direct.eu`;
    const pendingVerifiedEmail = `verified.user.${Date.now()}@direct.eu`;
    const db = await ensureSeeded();

    try {
      await db.insert(authUsers).values({
        id: existingUserId,
        name: 'Existing User',
        email: existingMixedEmail,
        emailVerified: false,
      });

      setTestAuthSession(owner);
      const wsRes = await createWorkspaceRoute(
        jsonReq('http://localhost/api/workspaces', 'POST', {
          name: 'Direct Invite Workspace',
        })
      );
      expect(wsRes.status).toBe(201);
      const { workspace } = await wsRes.json();

      const formRes = await createFormRoute(
        jsonReq('http://localhost/api/forms', 'POST', {
          title: 'Direct Invite Form',
          workspaceId: workspace.id,
        })
      );
      expect(formRes.status).toBe(201);
      const { form } = await formRes.json();
      createdFormIds.push(form.id);

      // 1. Existing account is matched case-insensitively and bound immediately by admin
      const invExisting = await inviteMemberRoute(
        jsonReq(
          `http://localhost/api/workspaces/${workspace.id}/members`,
          'POST',
          {
            email: existingMixedEmail.toLowerCase(),
            role: 'editor',
          }
        ),
        { params: Promise.resolve({ id: workspace.id }) }
      );
      expect(invExisting.status).toBe(201);
      const invExistingJson = await invExisting.json();
      expect(invExistingJson.member.userId).toBe(existingUserId);

      // 2. Pending invite gets a signed inviteToken and cannot be hijacked by an unverified account
      const invPending = await inviteMemberRoute(
        jsonReq(
          `http://localhost/api/workspaces/${workspace.id}/members`,
          'POST',
          {
            email: pendingEmail,
            role: 'editor',
          }
        ),
        { params: Promise.resolve({ id: workspace.id }) }
      );
      expect(invPending.status).toBe(201);
      const invPendingJson = await invPending.json();
      expect(invPendingJson.member.userId).toBeNull();
      expect(invPendingJson.member.inviteToken).toBeTruthy();
      expect(invPendingJson.inviteUrl).toContain(invPendingJson.member.inviteToken);

      setTestAuthSession({
        sub: `attacker-${Date.now()}`,
        name: 'Unverified Attacker',
        email: pendingEmail,
        emailVerified: false,
      });

      const unverifiedWs = await (await listWorkspacesRoute()).json();
      expect(
        unverifiedWs.workspaces.some((w: { id: string }) => w.id === workspace.id)
      ).toBe(false);
      const unverifiedFormGet = await getFormRoute(
        new Request(`http://localhost/api/forms/${form.id}`),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(unverifiedFormGet.status).toBe(403);

      // 3. Wrong-email user with the token is rejected (403)
      setTestAuthSession({
        sub: `wrong-email-${Date.now()}`,
        name: 'Wrong Email',
        email: 'someone-else@direct.eu',
        emailVerified: false,
      });
      const wrongEmailAccept = await acceptInviteRoute(
        jsonReq('http://localhost/api/workspaces/invites/accept', 'POST', {
          token: invPendingJson.member.inviteToken,
        })
      );
      expect(wrongEmailAccept.status).toBe(403);

      // 4. Matching user WITH the inviteToken claims membership
      setTestAuthSession({
        sub: `invited-${Date.now()}`,
        name: 'Invited User',
        email: pendingEmail,
        emailVerified: false,
      });
      const acceptRes = await acceptInviteRoute(
        jsonReq('http://localhost/api/workspaces/invites/accept', 'POST', {
          token: invPendingJson.member.inviteToken,
        })
      );
      expect(acceptRes.status).toBe(200);
      expect((await acceptRes.json()).workspaceId).toBe(workspace.id);

      const claimedFormGet = await getFormRoute(
        new Request(`http://localhost/api/forms/${form.id}`),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(claimedFormGet.status).toBe(200);

      // 5. Verified email user auto-claims pending invite
      setTestAuthSession(owner);
      const invVerified = await inviteMemberRoute(
        jsonReq(
          `http://localhost/api/workspaces/${workspace.id}/members`,
          'POST',
          {
            email: pendingVerifiedEmail,
            role: 'editor',
          }
        ),
        { params: Promise.resolve({ id: workspace.id }) }
      );
      expect(invVerified.status).toBe(201);

      setTestAuthSession({
        sub: `verified-user-${Date.now()}`,
        name: 'Verified User',
        email: pendingVerifiedEmail,
        emailVerified: true,
      });
      const verifiedWs = await (await listWorkspacesRoute()).json();
      expect(
        verifiedWs.workspaces.some(
          (w: { id: string; role: string }) =>
            w.id === workspace.id && w.role === 'editor'
        )
      ).toBe(true);
    } finally {
      await db.delete(authUsers).where(eq(authUsers.id, existingUserId));
    }
  });

  it('detects broken block key references across client.js, server.js, visibleIf, and expressions', () => {
    const broken = findBrokenScriptKeyReferences({
      currentBlocks: [
        { id: '1', key: 'email', type: 'email', label: 'Email' },
        {
          id: '2',
          key: 'company',
          type: 'text',
          label: 'Company',
          visibleIf: 'values.needInvoice === true',
        },
        {
          id: '3',
          key: 'total',
          type: 'computed',
          label: 'Total',
          expression: '(values.seats || 0) * 25',
        },
      ],
      clientScript: `
        function onChange(fieldKey, value, form) {
          if (fieldKey === 'vatNumber') {
            form.setError('vatNumber', 'Invalid');
          }
          console.log(form.values.email);
        }
      `,
      serverScript: `
        function onSubmit({ values }) {
          return { vat: values.vatNumber, ref: values.promo_code };
        }
      `,
    });

    expect(broken).toEqual([
      { key: 'needInvoice', locations: ['visibleIf'] },
      { key: 'promo_code', locations: ['server.js'] },
      { key: 'seats', locations: ['expression'] },
      { key: 'vatNumber', locations: ['client.js', 'server.js'] },
    ]);
  });
});
