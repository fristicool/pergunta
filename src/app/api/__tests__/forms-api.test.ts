import { describe, expect, it } from 'vitest';
import { GET as listForms, POST as createFormRoute } from '@/app/api/forms/route';
import {
  DELETE as deleteFormRoute,
  GET as getFormRoute,
  PATCH as patchFormRoute,
  PUT as putFormRoute,
} from '@/app/api/forms/[id]/route';
import { POST as duplicateFormRoute } from '@/app/api/forms/[id]/duplicate/route';
import { POST as dryRunRoute } from '@/app/api/forms/[id]/dry-run/route';
import { GET as listRevisionsRoute } from '@/app/api/forms/[id]/revisions/route';
import { DELETE as deleteSubmissionRoute } from '@/app/api/forms/[id]/submissions/[submissionId]/route';
import { GET as getBySlugRoute } from '@/app/api/forms/by-slug/[slug]/route';
import { POST as submitFormRoute } from '@/app/api/forms/[id]/submit/route';
import { SHOWCASE_FORM_SLUG } from '@/db/seed';

function makeJsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('REST API routes (/api/forms/**)', () => {
  it('lists forms including the seeded showcase form and resolves by slug', async () => {
    const res = await listForms();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.forms)).toBe(true);

    const showcase = data.forms.find(
      (f: { slug: string }) => f.slug === SHOWCASE_FORM_SLUG
    );
    expect(showcase).toBeDefined();
    expect(showcase.title).toBe('Event Ticket & VAT Checkout');
    expect(showcase.theme).toBeDefined();

    const bySlugRes = await getBySlugRoute(
      new Request(`http://localhost/api/forms/by-slug/${SHOWCASE_FORM_SLUG}`),
      { params: Promise.resolve({ slug: SHOWCASE_FORM_SLUG }) }
    );
    expect(bySlugRes.status).toBe(200);
    const bySlugData = await bySlugRes.json();
    expect(bySlugData.form.id).toBe(showcase.id);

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
});
