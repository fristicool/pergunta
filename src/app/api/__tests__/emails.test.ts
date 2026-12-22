import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as replayEmailRoute } from '@/app/api/forms/[id]/emails/[deliveryId]/replay/route';
import { GET as listEmailsRoute } from '@/app/api/forms/[id]/emails/route';
import { POST as submitFormRoute } from '@/app/api/forms/[id]/submit/route';
import { createForm, deleteForm, getPublicFormBySlug } from '@/db/queries';
import { setTestAuthSession } from '@/lib/auth';
import { interpolateEmailTemplate } from '@/lib/email';

const createdIds: string[] = [];
const originalFetch = globalThis.fetch;

beforeEach(() => {
  setTestAuthSession({
    sub: 'email-test-owner',
    name: 'Ada Lovelace',
    email: 'ada@pergunta.eu',
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  setTestAuthSession(undefined);
  while (createdIds.length > 0) {
    const id = createdIds.pop()!;
    await deleteForm(id);
  }
});

describe('Transactional Email Notifications', () => {
  it('interpolates values.*, result.*, and form.* variables cleanly', () => {
    const output = interpolateEmailTemplate(
      'Hi {{ values.name }}, order {{ result.referenceCode }} for {{ form.title }} is €{{ result.total }}.',
      {
        values: { name: 'Ada' },
        result: { referenceCode: 'PG-1001', total: '121.00' },
        form: { title: 'Summit 2026' },
      }
    );
    expect(output).toBe(
      'Hi Ada, order PG-1001 for Summit 2026 is €121.00.'
    );
  });

  it('dispatches owner notification and respondent receipt on submit and supports 1-click replay', async () => {
    const form = await createForm(
      {
        title: 'EU Ticket Order',
        description: '',
        blocks: [
          { id: 'n', key: 'name', type: 'text', label: 'Name', required: true },
          { id: 'e', key: 'email', type: 'email', label: 'Email', required: true },
        ],
        clientScript: '',
        serverScript: `
          function onSubmit() {
            return { referenceCode: 'ORD-42', total: '98.00' };
          }
        `,
        scriptConfig: {
          allowedDomains: [],
          secrets: { RESEND_API_KEY: 're_test_123' },
        },
        emailConfig: {
          provider: 'resend',
          from: 'Orders <orders@pergunta.eu>',
          ownerNotification: {
            enabled: true,
            to: 'ops@pergunta.eu',
            subject: 'New order {{ result.referenceCode }}',
            body: 'Buyer: {{ values.name }} ({{ values.email }})',
            replyTo: '{{ values.email }}',
          },
          respondentReceipt: {
            enabled: true,
            to: '{{ values.email }}',
            subject: 'Receipt {{ result.referenceCode }}',
            body: 'Thanks {{ values.name }}! Total: €{{ result.total }}',
          },
        },
      },
      { ownerId: 'email-test-owner' }
    );
    createdIds.push(form.id);

    // Public runner form loader must strip emailConfig so owner emails never leak
    const publicForm = await getPublicFormBySlug(form.slug);
    expect(publicForm?.emailConfig).toBeUndefined();

    // First send: owner succeeds, respondent fails with HTTP 500
    let callCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://api.resend.com/emails');
      callCount += 1;
      const body = JSON.parse(String(init?.body));
      if (callCount === 2) {
        return new Response(JSON.stringify({ message: 'Upstream timeout' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: `msg_${callCount}`, to: body.to }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const submitRes = await submitFormRoute(
      new Request(`http://localhost/api/forms/${form.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values: { name: 'Ada', email: 'ada@acme.eu' },
        }),
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    // Submission succeeds even when one email fails
    expect(submitRes.status).toBe(201);

    const listRes = await listEmailsRoute(
      new Request(`http://localhost/api/forms/${form.id}/emails`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.configuredProvider).toBe('resend');
    expect(listData.deliveries).toHaveLength(2);

    const failed = listData.deliveries.find((d: { ok: boolean }) => !d.ok);
    const sent = listData.deliveries.find((d: { ok: boolean }) => d.ok);
    expect(sent.subject).toBe('New order ORD-42');
    expect(failed.subject).toBe('Receipt ORD-42');
    expect(failed.to).toBe('ada@acme.eu');
    expect(failed.bodyText).toBe('Thanks Ada! Total: €98.00');

    // Replay the failed email -> succeeds with attempts: 2
    const replayRes = await replayEmailRoute(
      new Request(`http://localhost/api/forms/${form.id}/emails/${failed.id}/replay`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id: form.id, deliveryId: failed.id }) }
    );
    expect(replayRes.status).toBe(200);
    const replayData = await replayRes.json();
    expect(replayData.delivery.ok).toBe(true);
    expect(replayData.delivery.attempts).toBe(2);
    expect(replayData.delivery.id).not.toBe(failed.id);
  });

  it('supports Postmark transport cleanly', async () => {
    const form = await createForm(
      {
        title: 'Postmark Form',
        description: '',
        blocks: [{ id: 'e', key: 'email', type: 'email', label: 'Email' }],
        clientScript: '',
        serverScript: '',
        scriptConfig: {
          allowedDomains: [],
          secrets: { POSTMARK_SERVER_TOKEN: 'pm_test_token' },
        },
        emailConfig: {
          provider: 'postmark',
          from: 'hi@pergunta.eu',
          respondentReceipt: {
            enabled: true,
            to: '{{ values.email }}',
            subject: 'Got it!',
            body: 'We received your message.',
          },
        },
      },
      { ownerId: 'email-test-owner' }
    );
    createdIds.push(form.id);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://api.postmarkapp.com/email');
      const headers = init?.headers as Record<string, string>;
      expect(headers['X-Postmark-Server-Token']).toBe('pm_test_token');
      return new Response(JSON.stringify({ MessageID: 'pm-123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const res = await submitFormRoute(
      new Request(`http://localhost/api/forms/${form.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: { email: 'grace@acme.eu' } }),
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(res.status).toBe(201);

    const listData = await (
      await listEmailsRoute(
        new Request(`http://localhost/api/forms/${form.id}/emails`),
        { params: Promise.resolve({ id: form.id }) }
      )
    ).json();
    expect(listData.deliveries[0]).toMatchObject({
      ok: true,
      provider: 'postmark',
      providerMessageId: 'pm-123',
      to: 'grace@acme.eu',
    });
  });
});
