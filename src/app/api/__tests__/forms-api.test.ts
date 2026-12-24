import dns from 'node:dns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTestAuthSession } from '@/lib/auth';
import { GET as listForms, POST as createFormRoute } from '@/app/api/forms/route';
import {
  DELETE as deleteFormRoute,
  GET as getFormRoute,
  PATCH as patchFormRoute,
  PUT as putFormRoute,
} from '@/app/api/forms/[id]/route';
import { POST as actionRoute } from '@/app/api/forms/[id]/action/route';
import { GET as listDeliveriesRoute } from '@/app/api/forms/[id]/deliveries/route';
import { POST as replayDeliveryRoute } from '@/app/api/forms/[id]/deliveries/[deliveryId]/replay/route';
import { POST as duplicateFormRoute } from '@/app/api/forms/[id]/duplicate/route';
import { POST as dryRunRoute } from '@/app/api/forms/[id]/dry-run/route';
import {
  DELETE as deleteKvRoute,
  GET as getKvRoute,
  PUT as putKvRoute,
} from '@/app/api/forms/[id]/kv/route';
import { GET as listRevisionsRoute } from '@/app/api/forms/[id]/revisions/route';
import { DELETE as deleteSubmissionRoute } from '@/app/api/forms/[id]/submissions/[submissionId]/route';
import { POST as directFormUploadRoute } from '@/app/api/forms/[id]/uploads/direct/route';
import { POST as presignUploadRoute } from '@/app/api/forms/[id]/uploads/presign/route';
import { GET as getBySlugRoute } from '@/app/api/forms/by-slug/[slug]/route';
import { POST as submitFormRoute } from '@/app/api/forms/[id]/submit/route';
import { GET as healthRoute } from '@/app/api/health/route';
import { POST as directAssetUploadRoute } from '@/app/api/uploads/direct/route';
import { SHOWCASE_FORM_SLUG } from '@/db/seed';

function makeJsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('REST API routes (/api/forms/**)', () => {
  const OWNER_USER = {
    sub: 'auth0|test-owner',
    email: 'owner@pergunta.dev',
    name: 'Test Owner',
  };

  beforeEach(() => {
    setTestAuthSession(OWNER_USER);
  });

  afterEach(() => {
    setTestAuthSession(undefined);
  });

  it('lists forms including the seeded showcase form and resolves by slug', async () => {
    const res = await listForms();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.forms)).toBe(true);

    const starter = data.forms.find(
      (f: { slug: string; title: string }) =>
        f.slug.startsWith(SHOWCASE_FORM_SLUG) &&
        f.title === 'Event Ticket & VAT Checkout'
    );
    expect(starter).toBeDefined();
    expect(starter.title).toBe('Event Ticket & VAT Checkout');
    expect(starter.theme).toBeDefined();

    const bySlugRes = await getBySlugRoute(
      new Request(`http://localhost/api/forms/by-slug/${SHOWCASE_FORM_SLUG}`),
      { params: Promise.resolve({ slug: SHOWCASE_FORM_SLUG }) }
    );
    expect(bySlugRes.status).toBe(200);
    const bySlugData = await bySlugRes.json();
    expect(bySlugData.form.slug).toBe(SHOWCASE_FORM_SLUG);
    // Public slug endpoint must never leak serverScript, emailConfig, fixtures, or secrets
    expect(bySlugData.form.serverScript).toBe('');
    expect(bySlugData.form.emailConfig).toBeUndefined();
    expect(bySlugData.form.fixtures).toEqual([]);
    expect(bySlugData.form.scriptConfig).toEqual({ allowedDomains: [], secrets: {} });

    const missingSlugRes = await getBySlugRoute(
      new Request('http://localhost/api/forms/by-slug/does-not-exist-xyz'),
      { params: Promise.resolve({ slug: 'does-not-exist-xyz' }) }
    );
    expect(missingSlugRes.status).toBe(404);
  });

  it('supports starter creation, CRUD, slug conflicts, validation, and submit handling', async () => {
    const createdIds: string[] = [];

    try {
      // 1. Blank POST creates a starter form
      const blankRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {})
      );
      expect(blankRes.status).toBe(201);
      const blankData = await blankRes.json();
      expect(blankData.form.title).toBe('Untitled Form');
      expect(blankData.form.slug).toMatch(/^untitled-form-[a-z0-9]+$/);
      expect(blankData.form.blocks.length).toBeGreaterThanOrEqual(2);
      expect(blankData.form.clientScript).toContain('onLoad');
      expect(blankData.form.serverScript).toContain('onSubmit');
      expect(blankData.form.theme).toEqual({});
      const formId: string = blankData.form.id;
      const formSlug: string = blankData.form.slug;
      createdIds.push(formId);

      // 2. Duplicate slug returns 409
      const dupRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          title: 'Duplicate Slug Form',
          slug: formSlug,
        })
      );
      expect(dupRes.status).toBe(409);

      // 3. Invalid slug returns 400
      const invalidRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          title: 'Bad Slug',
          slug: 'Not Valid Slug!',
        })
      );
      expect(invalidRes.status).toBe(400);

      // 4. PATCH updates form fields including theme and new block types
      const patchRes = await patchFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}`, 'PATCH', {
          title: 'Updated API Test Form',
          theme: {
            cover: 'preset:mist',
            icon: '⚡',
            accentColor: '#4F46E5',
            submitLabel: 'Send now',
          },
          blocks: [
            { id: 'b1', key: 'name', type: 'text', label: 'Name', required: true },
            { id: 'b2', key: 'sep', type: 'divider', label: '' },
            { id: 'b3', key: 'details', type: 'textarea', label: 'Details' },
            { id: 'b4', key: 'when', type: 'date', label: 'Date' },
            { id: 'b5', key: 'rating', type: 'rating', label: 'Rating' },
            {
              id: 'b6',
              key: 'source',
              type: 'hidden',
              label: 'Source',
              defaultValue: 'api-test',
            },
          ],
          serverScript: `function onSubmit({ values, formMeta }) {
            return { greeting: 'Hi ' + values.name, slug: formMeta.slug };
          }`,
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(patchRes.status).toBe(200);
      const patchData = await patchRes.json();
      expect(patchData.form.title).toBe('Updated API Test Form');
      expect(patchData.form.theme).toEqual({
        cover: 'preset:mist',
        icon: '⚡',
        accentColor: '#4F46E5',
        submitLabel: 'Send now',
      });
      expect(patchData.form.blocks).toHaveLength(6);

      // 5. PUT delegates to PATCH
      const putRes = await putFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}`, 'PUT', {
          description: 'Updated via PUT',
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(putRes.status).toBe(200);
      const putData = await putRes.json();
      expect(putData.form.description).toBe('Updated via PUT');
      expect(putData.form.theme.icon).toBe('⚡');

      // 6. PATCH slug conflict returns 409
      const conflictPatch = await patchFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}`, 'PATCH', {
          slug: SHOWCASE_FORM_SLUG,
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(conflictPatch.status).toBe(409);

      // 7a. Missing required field returns 400
      const missingReqRes = await submitFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}/submit`, 'POST', {
          values: { rating: 5 },
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(missingReqRes.status).toBe(400);

      // 7. POST submit succeeds -> 201 and stores submission
      const submitRes = await submitFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}/submit`, 'POST', {
          values: { name: 'Alan Turing', rating: 5, source: 'api-test' },
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(submitRes.status).toBe(201);
      const submitData = await submitRes.json();
      expect(submitData.serverResult.ok).toBe(true);
      expect(submitData.serverResult.output).toEqual({
        greeting: 'Hi Alan Turing',
        slug: formSlug,
      });
      expect(submitData.submission.values).toEqual({
        name: 'Alan Turing',
        rating: 5,
        source: 'api-test',
      });
      expect(submitData.submission.serverOutput).toEqual({
        greeting: 'Hi Alan Turing',
        slug: formSlug,
      });
      const submissionId: string = submitData.submission.id;

      // 8. GET /api/forms/[id] returns form + persisted submission
      const getRes = await getFormRoute(
        new Request(`http://localhost/api/forms/${formId}`),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(getRes.status).toBe(200);
      const getData = await getRes.json();
      expect(getData.form.id).toBe(formId);
      expect(getData.submissions).toHaveLength(1);

      // 9. Failing server script returns 422 (not 500) and does not persist
      await patchFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}`, 'PATCH', {
          serverScript: `function onSubmit() { throw new Error('Boom in server script'); }`,
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      const failedSubmit = await submitFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}/submit`, 'POST', {
          values: { name: 'Should Fail' },
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(failedSubmit.status).toBe(422);
      const failedData = await failedSubmit.json();
      expect(failedData.error).toContain('Boom in server script');
      expect(failedData.serverResult.ok).toBe(false);

      // Confirm submission count did not increase
      const afterFailGet = await getFormRoute(
        new Request(`http://localhost/api/forms/${formId}`),
        { params: Promise.resolve({ id: formId }) }
      );
      const afterFailData = await afterFailGet.json();
      expect(afterFailData.submissions).toHaveLength(1);

      // 10. DELETE submission route removes submission and returns 404 on repeat
      const delSubRes = await deleteSubmissionRoute(
        new Request(
          `http://localhost/api/forms/${formId}/submissions/${submissionId}`,
          { method: 'DELETE' }
        ),
        { params: Promise.resolve({ id: formId, submissionId }) }
      );
      expect(delSubRes.status).toBe(200);
      expect(await delSubRes.json()).toEqual({ deleted: true });

      const missingDelSub = await deleteSubmissionRoute(
        new Request(
          `http://localhost/api/forms/${formId}/submissions/${submissionId}`,
          { method: 'DELETE' }
        ),
        { params: Promise.resolve({ id: formId, submissionId }) }
      );
      expect(missingDelSub.status).toBe(404);

      // 11. DELETE removes form and returns 404 thereafter
      const delRes = await deleteFormRoute(
        new Request(`http://localhost/api/forms/${formId}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ deleted: true });

      const missingGet = await getFormRoute(
        new Request(`http://localhost/api/forms/${formId}`),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(missingGet.status).toBe(404);
    } finally {
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('supports templateId instantiation and POST /api/forms/[id]/duplicate', async () => {
    const createdIds: string[] = [];

    try {
      // Unknown template returns 400
      const badTemplate = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          templateId: 'non-existent-template',
        })
      );
      expect(badTemplate.status).toBe(400);

      // Instantiate saas-quote template
      const saasRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          templateId: 'saas-quote',
        })
      );
      expect(saasRes.status).toBe(201);
      const saasData = await saasRes.json();
      createdIds.push(saasData.form.id);
      expect(saasData.form.title).toBe('SaaS Pricing Quote Calculator');
      expect(saasData.form.slug).toMatch(/^saas-pricing-quote-[a-z0-9]+$/);
      expect(saasData.form.theme).toMatchObject({
        cover: 'preset:sky',
        icon: '💼',
        accentColor: '#0070D7',
        submitLabel: 'Request quote',
      });
      expect(
        saasData.form.blocks.some(
          (b: { type: string }) => b.type === 'textarea'
        )
      ).toBe(true);

      // Instantiate bug-triage template
      const bugRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          templateId: 'bug-triage',
        })
      );
      expect(bugRes.status).toBe(201);
      const bugData = await bugRes.json();
      createdIds.push(bugData.form.id);
      expect(bugData.form.title).toBe('Bug Report & Triage Intake');
      expect(
        bugData.form.blocks.some((b: { type: string }) => b.type === 'rating')
      ).toBe(true);
      expect(
        bugData.form.blocks.some((b: { type: string }) => b.type === 'date')
      ).toBe(true);
      expect(
        bugData.form.blocks.some((b: { type: string }) => b.type === 'hidden')
      ).toBe(true);

      // Duplicate route creates a full clone with 201
      const dupRes = await duplicateFormRoute(
        new Request(
          `http://localhost/api/forms/${saasData.form.id}/duplicate`,
          { method: 'POST' }
        ),
        { params: Promise.resolve({ id: saasData.form.id }) }
      );
      expect(dupRes.status).toBe(201);
      const dupData = await dupRes.json();
      createdIds.push(dupData.form.id);
      expect(dupData.form.id).not.toBe(saasData.form.id);
      expect(dupData.form.title).toBe('SaaS Pricing Quote Calculator (Copy)');
      expect(dupData.form.slug).not.toBe(saasData.form.slug);
      expect(dupData.form.theme).toEqual(saasData.form.theme);
      expect(dupData.form.blocks).toEqual(saasData.form.blocks);

      // Duplicate missing form returns 404
      const missingDup = await duplicateFormRoute(
        new Request('http://localhost/api/forms/missing-id/duplicate', {
          method: 'POST',
        }),
        { params: Promise.resolve({ id: 'missing-id' }) }
      );
      expect(missingDup.status).toBe(404);
    } finally {
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('supports dry-run (zero DB writes), revisions API, async submit with ctx.secrets, and secret stripping on by-slug', async () => {
    const createdIds: string[] = [];

    try {
      const createRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          title: 'IDE Dry-Run Test Form',
          fixtures: [
            {
              id: 'fix-1',
              name: 'Default fixture',
              values: { name: 'Ada' },
              expectOutputKeys: ['greeting'],
            },
          ],
          scriptConfig: {
            allowedDomains: ['api.example.com'],
            secrets: { SIGNING_KEY: 'top-secret-key' },
          },
          serverScript: `async function onSubmit({ values, ctx }) {
            return {
              greeting: 'Hello ' + values.name,
              hasSecret: ctx.secrets.SIGNING_KEY === 'top-secret-key',
            };
          }`,
        })
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()).form;
      createdIds.push(created.id);
      expect(created.fixtures).toHaveLength(1);
      expect(created.scriptConfig.secrets.SIGNING_KEY).toBe('top-secret-key');

      // by-slug strips secrets
      const pubRes = await getBySlugRoute(
        new Request(`http://localhost/api/forms/by-slug/${created.slug}`),
        { params: Promise.resolve({ slug: created.slug }) }
      );
      expect(pubRes.status).toBe(200);
      const pubData = await pubRes.json();
      expect(pubData.form.scriptConfig).toEqual({
        allowedDomains: [],
        secrets: {},
      });

      // Dry-run executes server script without writing any submission to DB
      const dryRes = await dryRunRoute(
        makeJsonRequest(`http://localhost/api/forms/${created.id}/dry-run`, 'POST', {
          values: { name: 'Grace' },
        }),
        { params: Promise.resolve({ id: created.id }) }
      );
      expect(dryRes.status).toBe(200);
      const dryData = await dryRes.json();
      expect(dryData.serverResult.ok).toBe(true);
      expect(dryData.serverResult.output).toEqual({
        greeting: 'Hello Grace',
        hasSecret: true,
      });

      // Dry-run with unsaved draft serverScript override
      const draftDryRes = await dryRunRoute(
        makeJsonRequest(`http://localhost/api/forms/${created.id}/dry-run`, 'POST', {
          values: { name: 'Alan' },
          serverScript: `function onSubmit({ values }) { return { draft: true, who: values.name }; }`,
        }),
        { params: Promise.resolve({ id: created.id }) }
      );
      expect(draftDryRes.status).toBe(200);
      const draftDryData = await draftDryRes.json();
      expect(draftDryData.serverResult.output).toEqual({ draft: true, who: 'Alan' });

      // Confirm ZERO submissions were written by dry-runs
      const afterDryGet = await getFormRoute(
        new Request(`http://localhost/api/forms/${created.id}`),
        { params: Promise.resolve({ id: created.id }) }
      );
      const afterDryData = await afterDryGet.json();
      expect(afterDryData.submissions).toHaveLength(0);
      expect(afterDryData.revisions).toHaveLength(1);

      // Update serverScript -> revision count increments via GET /revisions
      await patchFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${created.id}`, 'PATCH', {
          serverScript: `async function onSubmit({ values, ctx }) {
            return {
              greeting: 'Updated ' + values.name,
              hasSecret: ctx.secrets.SIGNING_KEY === 'top-secret-key',
            };
          }`,
        }),
        { params: Promise.resolve({ id: created.id }) }
      );

      const revsRes = await listRevisionsRoute(
        new Request(`http://localhost/api/forms/${created.id}/revisions`),
        { params: Promise.resolve({ id: created.id }) }
      );
      expect(revsRes.status).toBe(200);
      const revsData = await revsRes.json();
      expect(revsData.revisions).toHaveLength(2);
      expect(revsData.revisions[0].serverScript).toContain('Updated ');

      // Async submit persists submission using stored scriptConfig secrets
      const submitRes = await submitFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${created.id}/submit`, 'POST', {
          values: { name: 'Katherine' },
        }),
        { params: Promise.resolve({ id: created.id }) }
      );
      expect(submitRes.status).toBe(201);
      const submitData = await submitRes.json();
      expect(submitData.serverResult.ok).toBe(true);
      expect(submitData.serverResult.output).toEqual({
        greeting: 'Updated Katherine',
        hasSecret: true,
      });

      // Missing form returns 404 on dry-run and revisions
      const missingDry = await dryRunRoute(
        makeJsonRequest('http://localhost/api/forms/missing-id/dry-run', 'POST', {
          values: {},
        }),
        { params: Promise.resolve({ id: 'missing-id' }) }
      );
      expect(missingDry.status).toBe(404);

      const missingRevs = await listRevisionsRoute(
        new Request('http://localhost/api/forms/missing-id/revisions'),
        { params: Promise.resolve({ id: 'missing-id' }) }
      );
      expect(missingRevs.status).toBe(404);
    } finally {
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('supports POST /api/forms/[id]/action (valid, missing 422, dryRun draft, zero DB writes) and template scriptConfig preservation', async () => {
    const createdIds: string[] = [];

    try {
      // 1. Instantiating address-lookup template preserves scriptConfig.allowedDomains
      const addrRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          templateId: 'address-lookup',
        })
      );
      expect(addrRes.status).toBe(201);
      const addrForm = (await addrRes.json()).form;
      createdIds.push(addrForm.id);
      expect(addrForm.title).toBe('Live Address & API Lookup');
      expect(addrForm.scriptConfig).toEqual({
        allowedDomains: ['api.zippopotam.us'],
        secrets: {},
      });

      // 2. Valid saved action (loadCountries) returns 200 with actionResult
      const validActionRes = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${addrForm.id}/action`, 'POST', {
          action: 'loadCountries',
          params: {},
          values: {},
        }),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      expect(validActionRes.status).toBe(200);
      const validActionData = await validActionRes.json();
      expect(validActionData.actionResult.ok).toBe(true);
      expect(validActionData.actionResult.action).toBe('loadCountries');
      expect(Array.isArray(validActionData.actionResult.data)).toBe(true);
      expect(validActionData.actionResult.data.length).toBeGreaterThanOrEqual(5);

      // 3. Unknown action returns 422 with actionResult
      const missingActionRes = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${addrForm.id}/action`, 'POST', {
          action: 'nonExistentAction',
        }),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      expect(missingActionRes.status).toBe(422);
      const missingActionData = await missingActionRes.json();
      expect(missingActionData.error).toContain('nonExistentAction');
      expect(missingActionData.actionResult.ok).toBe(false);

      // 4. Empty action name returns 400
      const invalidReqRes = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${addrForm.id}/action`, 'POST', {
          action: '   ',
        }),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      expect(invalidReqRes.status).toBe(400);

      // 5. dryRun: true executes unsaved draft serverScript & draft secrets without leaking secrets
      const draftActionRes = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${addrForm.id}/action`, 'POST', {
          action: 'draftEcho',
          params: { code: 'BE' },
          values: { city: 'Brussels' },
          dryRun: true,
          serverScript: `const actions = {
            async draftEcho(params, ctx) {
              return {
                code: params.code,
                city: ctx.values.city,
                secretMatches: ctx.secrets.DRAFT_TOKEN === 'super-secret',
              };
            }
          };`,
          scriptConfig: {
            allowedDomains: ['api.example.com'],
            secrets: { DRAFT_TOKEN: 'super-secret' },
          },
        }),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      expect(draftActionRes.status).toBe(200);
      const draftActionData = await draftActionRes.json();
      expect(draftActionData.actionResult.ok).toBe(true);
      expect(draftActionData.actionResult.data).toEqual({
        code: 'BE',
        city: 'Brussels',
        secretMatches: true,
      });
      expect(JSON.stringify(draftActionData)).not.toContain('super-secret');

      // 6. Without dryRun: true, supplied serverScript override is ignored (security)
      const ignoredOverrideRes = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${addrForm.id}/action`, 'POST', {
          action: 'draftEcho',
          serverScript: `const actions = { draftEcho() { return 'hacked'; } };`,
        }),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      expect(ignoredOverrideRes.status).toBe(422);

      // 7. Missing form returns 404
      const missingFormRes = await actionRoute(
        makeJsonRequest('http://localhost/api/forms/missing-id/action', 'POST', {
          action: 'loadCountries',
        }),
        { params: Promise.resolve({ id: 'missing-id' }) }
      );
      expect(missingFormRes.status).toBe(404);

      // 8. Confirm ZERO submissions were written to DB by action calls
      const getAfterActions = await getFormRoute(
        new Request(`http://localhost/api/forms/${addrForm.id}`),
        { params: Promise.resolve({ id: addrForm.id }) }
      );
      const getAfterData = await getAfterActions.json();
      expect(getAfterData.submissions).toHaveLength(0);
    } finally {
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('supports KV CRUD API, dry-run onBeforeLoad & KV isolation, live webhook delivery logging, and replay endpoint', async () => {
    const createdIds: string[] = [];
    const originalFetch = globalThis.fetch;

    try {
      const createRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          title: 'Pro KV & Webhook API Form',
          scriptConfig: {
            allowedDomains: ['hooks.api-test.example'],
            secrets: { WEBHOOK_SECRET: 'api-test-secret' },
          },
          serverScript: `
            async function onBeforeLoad({ urlParams, ctx }) {
              const seats = await ctx.kv.get('seats_left');
              return {
                initialValues: {
                  seatsLeft: typeof seats === 'number' ? seats : 12,
                  ref: urlParams.ref || 'none',
                },
                meta: { loaded: true },
              };
            }

            const actions = {
              async bump(_p, ctx) {
                return { counter: await ctx.kv.incr('action_hits', 1) };
              },
            };

            async function onSubmit({ values, ctx }) {
              const left = await ctx.kv.incr('seats_left', -(Number(values.seats || 1)));
              const wh = await ctx.webhook(
                'https://hooks.api-test.example/webhook',
                { buyer: values.name, seatsLeft: left },
                { secret: ctx.secrets.WEBHOOK_SECRET, maxRetries: 1 }
              );
              return { seatsLeft: left, webhookOk: wh.ok, status: wh.status };
            }
          `,
        })
      );
      expect(createRes.status).toBe(201);
      const form = (await createRes.json()).form;
      createdIds.push(form.id);

      // 1. KV PUT / GET / DELETE
      const putRes = await putKvRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/kv`, 'PUT', {
          key: 'seats_left',
          value: 10,
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(putRes.status).toBe(200);
      expect((await putRes.json()).entry).toMatchObject({
        key: 'seats_left',
        value: 10,
      });

      await putKvRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/kv`, 'PUT', {
          key: 'temp_key',
          value: 'remove-me',
        }),
        { params: Promise.resolve({ id: form.id }) }
      );

      const getKvRes = await getKvRoute(
        new Request(`http://localhost/api/forms/${form.id}/kv`),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(getKvRes.status).toBe(200);
      const kvListData = await getKvRes.json();
      expect(kvListData.entries).toHaveLength(2);

      const delKvRes = await deleteKvRoute(
        new Request(`http://localhost/api/forms/${form.id}/kv?key=temp_key`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(delKvRes.status).toBe(200);
      expect(await delKvRes.json()).toEqual({ deleted: true });

      // 2. Dry-run mode: 'onBeforeLoad'
      const beforeDryRes = await dryRunRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/dry-run`, 'POST', {
          mode: 'onBeforeLoad',
          urlParams: { ref: 'newsletter' },
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(beforeDryRes.status).toBe(200);
      const beforeDryData = await beforeDryRes.json();
      expect(beforeDryData.beforeLoadResult.ok).toBe(true);
      expect(beforeDryData.beforeLoadResult.initialValues).toEqual({
        seatsLeft: 10,
        ref: 'newsletter',
      });

      // Mock globalThis.fetch and DNS lookup for webhook calls (public IP)
      const lookupSpy = vi
        .spyOn(dns.promises, 'lookup')
        .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response(JSON.stringify({ received: fetchCalls }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      // 3. Dry-run onSubmit does NOT mutate KV or persist webhook deliveries
      const drySubmitRes = await dryRunRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/dry-run`, 'POST', {
          values: { name: 'Dry Ada', seats: 4 },
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(drySubmitRes.status).toBe(200);
      const drySubmitData = await drySubmitRes.json();
      expect(drySubmitData.serverResult.ok).toBe(true);
      expect(drySubmitData.serverResult.output).toMatchObject({
        seatsLeft: 6,
        webhookOk: true,
      });
      expect(drySubmitData.serverResult.kvChanges).toHaveLength(1);
      expect(drySubmitData.serverResult.webhookDeliveries).toHaveLength(1);

      // Confirm KV is STILL 10 and DB has 0 deliveries
      const kvAfterDry = await (
        await getKvRoute(
          new Request(`http://localhost/api/forms/${form.id}/kv`),
          { params: Promise.resolve({ id: form.id }) }
        )
      ).json();
      expect(kvAfterDry.entries).toEqual([
        expect.objectContaining({ key: 'seats_left', value: 10 }),
      ]);
      const delivAfterDry = await (
        await listDeliveriesRoute(
          new Request(`http://localhost/api/forms/${form.id}/deliveries`),
          { params: Promise.resolve({ id: form.id }) }
        )
      ).json();
      expect(delivAfterDry.deliveries).toHaveLength(0);

      // 4. Dry-run action does NOT mutate KV, while live action DOES
      const dryAction = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/action`, 'POST', {
          action: 'bump',
          dryRun: true,
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect((await dryAction.json()).actionResult.data).toEqual({ counter: 1 });
      const liveAction = await actionRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/action`, 'POST', {
          action: 'bump',
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect((await liveAction.json()).actionResult.data).toEqual({ counter: 1 });

      // 5. Real submit mutates KV (10 -> 7) and persists webhook delivery linked to submission.id
      const liveSubmitRes = await submitFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${form.id}/submit`, 'POST', {
          values: { name: 'Real Ada', seats: 3 },
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(liveSubmitRes.status).toBe(201);
      const liveSubmitData = await liveSubmitRes.json();
      expect(liveSubmitData.serverResult.output).toMatchObject({
        seatsLeft: 7,
        webhookOk: true,
      });

      const deliveriesRes = await listDeliveriesRoute(
        new Request(`http://localhost/api/forms/${form.id}/deliveries`),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(deliveriesRes.status).toBe(200);
      const deliveriesData = await deliveriesRes.json();
      expect(deliveriesData.deliveries).toHaveLength(1);
      const originalDelivery = deliveriesData.deliveries[0];
      expect(originalDelivery.submissionId).toBe(liveSubmitData.submission.id);
      expect(originalDelivery.ok).toBe(true);
      expect(originalDelivery.signature).toMatch(/^sha256=[0-9a-f]{64}$/);

      // 6. Replay stored delivery creates a new delivery row
      const replayRes = await replayDeliveryRoute(
        new Request(
          `http://localhost/api/forms/${form.id}/deliveries/${originalDelivery.id}/replay`,
          { method: 'POST' }
        ),
        { params: Promise.resolve({ id: form.id, deliveryId: originalDelivery.id }) }
      );
      expect(replayRes.status).toBe(200);
      const replayData = await replayRes.json();
      expect(replayData.delivery.id).not.toBe(originalDelivery.id);
      expect(replayData.delivery.ok).toBe(true);
      expect(replayData.delivery.signature).toBe(originalDelivery.signature);

      const deliveriesAfterReplay = await (
        await listDeliveriesRoute(
          new Request(`http://localhost/api/forms/${form.id}/deliveries`),
          { params: Promise.resolve({ id: form.id }) }
        )
      ).json();
      expect(deliveriesAfterReplay.deliveries).toHaveLength(2);
    } finally {
      vi.restoreAllMocks();
      globalThis.fetch = originalFetch;
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('enforces Auth0 authentication (401) and ownership (403) while keeping public form submission/actions open', async () => {
    const createdIds: string[] = [];

    try {
      // Owner creates a form with a stored server action & onSubmit
      const createRes = await createFormRoute(
        makeJsonRequest('http://localhost/api/forms', 'POST', {
          title: 'Auth0 Ownership Test',
          blocks: [{ id: 'b1', key: 'name', type: 'text', label: 'Name' }],
          serverScript: `
            const actions = {
              ping(_params, ctx) {
                return { pong: true, viewer: ctx.user ? ctx.user.email : null };
              }
            };
            function onSubmit({ values, ctx }) {
              return { received: values.name || 'anon', viewer: ctx.user ? ctx.user.sub : null };
            }
          `,
        })
      );
      expect(createRes.status).toBe(201);
      const { form } = await createRes.json();
      createdIds.push(form.id);
      expect(form.ownerId).toBe(OWNER_USER.sub);

      // 1. Unauthenticated caller gets 401 on all protected builder/admin routes
      setTestAuthSession(null);

      expect((await listForms()).status).toBe(401);
      expect(
        (
          await createFormRoute(
            makeJsonRequest('http://localhost/api/forms', 'POST', {})
          )
        ).status
      ).toBe(401);
      expect(
        (
          await getFormRoute(
            new Request(`http://localhost/api/forms/${form.id}`),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await patchFormRoute(
            makeJsonRequest(`http://localhost/api/forms/${form.id}`, 'PATCH', {
              title: 'Hijacked',
            }),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await deleteFormRoute(
            new Request(`http://localhost/api/forms/${form.id}`, {
              method: 'DELETE',
            }),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await dryRunRoute(
            makeJsonRequest(
              `http://localhost/api/forms/${form.id}/dry-run`,
              'POST',
              { values: {} }
            ),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await getKvRoute(
            new Request(`http://localhost/api/forms/${form.id}/kv`),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await listDeliveriesRoute(
            new Request(`http://localhost/api/forms/${form.id}/deliveries`),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await actionRoute(
            makeJsonRequest(
              `http://localhost/api/forms/${form.id}/action`,
              'POST',
              {
                action: 'ping',
                dryRun: true,
                serverScript: 'const actions = { ping() { return 1; } };',
              }
            ),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(401);

      // 2. Public respondent routes STILL work when unauthenticated
      const pubSlugRes = await getBySlugRoute(
        new Request(`http://localhost/api/forms/by-slug/${form.slug}`),
        { params: Promise.resolve({ slug: form.slug }) }
      );
      expect(pubSlugRes.status).toBe(200);

      const pubActionRes = await actionRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/action`,
          'POST',
          { action: 'ping' }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(pubActionRes.status).toBe(200);
      expect((await pubActionRes.json()).actionResult.data).toEqual({
        pong: true,
        viewer: null,
      });

      const pubSubmitRes = await submitFormRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/submit`,
          'POST',
          { values: { name: 'Public User' } }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(pubSubmitRes.status).toBe(201);
      expect((await pubSubmitRes.json()).serverResult.output).toEqual({
        received: 'Public User',
        viewer: null,
      });

      // 3. Different authenticated user gets 403 on owner's form
      setTestAuthSession({
        sub: 'auth0|other-user',
        email: 'other@pergunta.dev',
        name: 'Other User',
      });

      expect(
        (
          await getFormRoute(
            new Request(`http://localhost/api/forms/${form.id}`),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await patchFormRoute(
            makeJsonRequest(`http://localhost/api/forms/${form.id}`, 'PATCH', {
              title: 'Cross-tenant edit',
            }),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await dryRunRoute(
            makeJsonRequest(
              `http://localhost/api/forms/${form.id}/dry-run`,
              'POST',
              { values: {} }
            ),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await actionRoute(
            makeJsonRequest(
              `http://localhost/api/forms/${form.id}/action`,
              'POST',
              {
                action: 'ping',
                dryRun: true,
                serverScript: 'const actions = { ping() { return 1; } };',
              }
            ),
            { params: Promise.resolve({ id: form.id }) }
          )
        ).status
      ).toBe(403);

      // Authenticated respondent on stored public action sees ctx.user
      const authedPublicAction = await actionRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/action`,
          'POST',
          { action: 'ping' }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(authedPublicAction.status).toBe(200);
      expect((await authedPublicAction.json()).actionResult.data).toEqual({
        pong: true,
        viewer: 'other@pergunta.dev',
      });
    } finally {
      setTestAuthSession(OWNER_USER);
      for (const id of createdIds) {
        await deleteFormRoute(
          new Request(`http://localhost/api/forms/${id}`, { method: 'DELETE' }),
          { params: Promise.resolve({ id }) }
        );
      }
    }
  });

  it('reports health status and handles R2 upload presign inline fallback + constraints', async () => {
    const healthRes = await healthRoute();
    expect(healthRes.status).toBe(200);
    const healthData = await healthRes.json();
    expect(healthData).toMatchObject({
      ok: true,
      db: 'pglite',
      r2Configured: false,
    });

    const createRes = await createFormRoute(
      makeJsonRequest('http://localhost/api/forms', 'POST', {
        title: 'Upload Presign Test',
        blocks: [
          {
            id: 'b-file',
            key: 'attachment',
            type: 'file',
            label: 'Attachment',
            accept: '.pdf,image/*',
            maxFileSizeMb: 2,
          },
        ],
      })
    );
    expect(createRes.status).toBe(201);
    const { form } = await createRes.json();

    try {
      // Unauthenticated respondent gets inline mode when R2 env vars are unset
      setTestAuthSession(null);
      const okPresign = await presignUploadRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/uploads/presign`,
          'POST',
          {
            blockKey: 'attachment',
            filename: 'spec.pdf',
            contentType: 'application/pdf',
            size: 2048,
          }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(okPresign.status).toBe(200);
      expect(await okPresign.json()).toEqual({ mode: 'inline' });

      // Invalid file type rejected with 400
      const badType = await presignUploadRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/uploads/presign`,
          'POST',
          {
            blockKey: 'attachment',
            filename: 'script.exe',
            contentType: 'application/x-msdownload',
            size: 512,
          }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(badType.status).toBe(400);

      // Oversized file rejected with 413
      const tooLarge = await presignUploadRoute(
        makeJsonRequest(
          `http://localhost/api/forms/${form.id}/uploads/presign`,
          'POST',
          {
            blockKey: 'attachment',
            filename: 'huge.pdf',
            contentType: 'application/pdf',
            size: 5 * 1024 * 1024,
          }
        ),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(tooLarge.status).toBe(413);
    } finally {
      setTestAuthSession(OWNER_USER);
      await deleteFormRoute(
        new Request(`http://localhost/api/forms/${form.id}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
    }
  });

  it('handles same-origin direct upload routes with auth, validation, and inline fallback', async () => {
    const createRes = await createFormRoute(
      makeJsonRequest('http://localhost/api/forms', 'POST', {
        title: 'Direct Upload Test',
        blocks: [
          {
            id: 'b-file',
            key: 'attachment',
            type: 'file',
            label: 'Attachment',
            accept: '.pdf,image/*',
            maxFileSizeMb: 1,
          },
        ],
      })
    );
    expect(createRes.status).toBe(201);
    const { form } = await createRes.json();

    try {
      // Unauthenticated builder direct upload rejected with 401
      setTestAuthSession(null);
      const unauthFd = new FormData();
      unauthFd.append('formId', form.id);
      unauthFd.append('kind', 'image');
      unauthFd.append(
        'file',
        new File([new Uint8Array([1, 2, 3])], 'banner.png', {
          type: 'image/png',
        })
      );
      const unauthRes = await directAssetUploadRoute(
        new Request('http://localhost/api/uploads/direct', {
          method: 'POST',
          body: unauthFd,
        })
      );
      expect(unauthRes.status).toBe(401);

      // Authenticated owner: non-image rejected with 400
      setTestAuthSession(OWNER_USER);
      const badAssetFd = new FormData();
      badAssetFd.append('formId', form.id);
      badAssetFd.append('kind', 'cover');
      badAssetFd.append(
        'file',
        new File([new Uint8Array([1, 2, 3])], 'notes.txt', {
          type: 'text/plain',
        })
      );
      const badAssetRes = await directAssetUploadRoute(
        new Request('http://localhost/api/uploads/direct', {
          method: 'POST',
          body: badAssetFd,
        })
      );
      expect(badAssetRes.status).toBe(400);

      // Authenticated owner: valid image returns 501 when R2 env vars are unset
      const okAssetFd = new FormData();
      okAssetFd.append('formId', form.id);
      okAssetFd.append('kind', 'cover');
      okAssetFd.append(
        'file',
        new File([new Uint8Array([137, 80, 78, 71])], 'cover.png', {
          type: 'image/png',
        })
      );
      const noR2Res = await directAssetUploadRoute(
        new Request('http://localhost/api/uploads/direct', {
          method: 'POST',
          body: okAssetFd,
        })
      );
      expect(noR2Res.status).toBe(501);

      // Respondent direct upload falls back to inline when R2 is unconfigured
      setTestAuthSession(null);
      const okFormFd = new FormData();
      okFormFd.append('blockKey', 'attachment');
      okFormFd.append(
        'file',
        new File([new Uint8Array([37, 80, 68, 70])], 'brief.pdf', {
          type: 'application/pdf',
        })
      );
      const okFormRes = await directFormUploadRoute(
        new Request(`http://localhost/api/forms/${form.id}/uploads/direct`, {
          method: 'POST',
          body: okFormFd,
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(okFormRes.status).toBe(200);
      expect(await okFormRes.json()).toEqual({ mode: 'inline' });

      // Respondent direct upload rejects disallowed file type with 400
      const badTypeFd = new FormData();
      badTypeFd.append('blockKey', 'attachment');
      badTypeFd.append(
        'file',
        new File([new Uint8Array([1, 2])], 'payload.exe', {
          type: 'application/x-msdownload',
        })
      );
      const badTypeRes = await directFormUploadRoute(
        new Request(`http://localhost/api/forms/${form.id}/uploads/direct`, {
          method: 'POST',
          body: badTypeFd,
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(badTypeRes.status).toBe(400);

      // Respondent direct upload rejects oversized file (>1MB) with 413
      const hugeFd = new FormData();
      hugeFd.append('blockKey', 'attachment');
      hugeFd.append(
        'file',
        new File([new Uint8Array(1024 * 1024 + 64)], 'huge.pdf', {
          type: 'application/pdf',
        })
      );
      const hugeRes = await directFormUploadRoute(
        new Request(`http://localhost/api/forms/${form.id}/uploads/direct`, {
          method: 'POST',
          body: hugeFd,
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(hugeRes.status).toBe(413);
    } finally {
      setTestAuthSession(OWNER_USER);
      await deleteFormRoute(
        new Request(`http://localhost/api/forms/${form.id}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: form.id }) }
      );
    }
  });
});
