import { describe, expect, it } from 'vitest';
import { GET as listForms, POST as createFormRoute } from '@/app/api/forms/route';
import {
  DELETE as deleteFormRoute,
  GET as getFormRoute,
  PATCH as patchFormRoute,
  PUT as putFormRoute,
} from '@/app/api/forms/[id]/route';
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

      // 4. PATCH updates form fields
      const patchRes = await patchFormRoute(
        makeJsonRequest(`http://localhost/api/forms/${formId}`, 'PATCH', {
          title: 'Updated API Test Form',
          serverScript: `function onSubmit({ values, formMeta }) {
            return { greeting: 'Hi ' + values.name, slug: formMeta.slug };
          }`,
        }),
        { params: Promise.resolve({ id: formId }) }
      );
      expect(patchRes.status).toBe(200);
      const patchData = await patchRes.json();
      expect(patchData.form.title).toBe('Updated API Test Form');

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
          values: { name: 'Alan Turing' },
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
      expect(submitData.submission.values).toEqual({ name: 'Alan Turing' });
      expect(submitData.submission.serverOutput).toEqual({
        greeting: 'Hi Alan Turing',
        slug: formSlug,
      });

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

      // 10. DELETE removes form and returns 404 thereafter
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
});
