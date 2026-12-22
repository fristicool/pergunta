import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as analyticsRoute } from '@/app/api/forms/[id]/analytics/route';
import { POST as eventsRoute } from '@/app/api/forms/[id]/events/route';
import { POST as submitRoute } from '@/app/api/forms/[id]/submit/route';
import { createForm, deleteForm } from '@/db/queries';
import { setTestAuthSession } from '@/lib/auth';

const createdIds: string[] = [];

beforeEach(() => {
  setTestAuthSession({
    sub: 'analytics-owner',
    name: 'Analytics Admin',
    email: 'analytics@pergunta.eu',
  });
});

afterEach(async () => {
  setTestAuthSession(undefined);
  while (createdIds.length > 0) {
    const id = createdIds.pop()!;
    await deleteForm(id);
  }
});

function postJson(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Privacy-First Funnel Analytics & Partial Submissions', () => {
  it('deduplicates views, tracks step drop-off, captures partial progress, and clears partial on submit', async () => {
    const form = await createForm(
      {
        title: 'Multi-Step Onboarding',
        description: '',
        blocks: [
          { id: '1', key: 'email', type: 'email', label: 'Email' },
          { id: 'pb', key: 'pb_1', type: 'page_break', label: 'Step 2' },
          { id: '2', key: 'company', type: 'text', label: 'Company' },
        ],
        clientScript: '',
        serverScript: '',
      },
      { ownerId: 'analytics-owner' }
    );
    createdIds.push(form.id);

    // Session A: views twice (deduped), starts, reaches step 2, submits
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-alpha-1',
        eventType: 'view',
        stepIndex: 0,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-alpha-1',
        eventType: 'view',
        stepIndex: 0,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-alpha-1',
        eventType: 'start',
        stepIndex: 0,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-alpha-1',
        eventType: 'step',
        stepIndex: 1,
        partialValues: { email: 'alpha@acme.eu' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );

    const submitRes = await submitRoute(
      postJson(`http://localhost/api/forms/${form.id}/submit`, {
        values: { email: 'alpha@acme.eu', company: 'ACME' },
        analyticsSessionId: 'sess-alpha-1',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(submitRes.status).toBe(201);

    // Session B: views, starts, reaches step 1 (leaves partial!)
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-beta-2',
        eventType: 'view',
        stepIndex: 0,
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    await eventsRoute(
      postJson(`http://localhost/api/forms/${form.id}/events`, {
        sessionId: 'sess-beta-2',
        eventType: 'start',
        stepIndex: 0,
        partialValues: { email: 'beta@acme.eu' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );

    const res = await analyticsRoute(
      new Request(`http://localhost/api/forms/${form.id}/analytics`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.summary).toMatchObject({
      views: 2,
      starts: 2,
      submissions: 1,
      startRate: 100,
      completionRate: 50,
      partialCount: 1,
    });
    expect(data.summary.steps).toEqual([
      { stepIndex: 1, views: 1, dropOffRate: 50 },
    ]);
    expect(data.partials).toHaveLength(1);
    expect(data.partials[0].values).toEqual({ email: 'beta@acme.eu' });
  });
});
