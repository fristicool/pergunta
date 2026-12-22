import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as invoicePdfRoute } from '@/app/api/forms/[id]/submissions/[submissionId]/invoice.pdf/route';
import { POST as publishRoute } from '@/app/api/forms/[id]/publish/route';
import { POST as createTokenRoute } from '@/app/api/tokens/route';
import {
  createForm,
  createSubmission,
  deleteForm,
  getFormById,
  updateForm,
  verifyApiToken,
} from '@/db/queries';
import { setTestAuthSession } from '@/lib/auth';
import { dispatchFormEmails } from '@/lib/email';
import { runServerScriptAsync } from '@/lib/engine/server-runner';
import { checkEuViesVat } from '@/lib/eu-vies';
import {
  generateSubmissionInvoicePdf,
  signInvoiceDownloadToken,
} from '@/lib/pdf-invoice';
import { pullForms, pushForms, runLocalFixtureTests } from '../../../../packages/cli/src/core.mjs';

const createdFormIds: string[] = [];
const tempDirs: string[] = [];
const originalFetch = globalThis.fetch;

beforeEach(() => {
  setTestAuthSession({
    sub: 'cli-test-user',
    name: 'Dev Tester',
    email: 'dev@pergunta.eu',
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  setTestAuthSession(undefined);
  while (createdFormIds.length > 0) {
    const id = createdFormIds.pop()!;
    await deleteForm(id);
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('P2.8 CLI, API Tokens, Staging/Publish & P2.9 EU VIES + PDF Invoices', () => {
  it('creates and verifies pg_live_ Bearer API tokens', async () => {
    const res = await createTokenRoute(
      new Request('http://localhost/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'GitHub Actions' }),
      })
    );
    expect(res.status).toBe(201);
    const { token, rawToken } = await res.json();
    expect(rawToken).toMatch(/^pg_live_[0-9a-f]{32}$/);
    expect(token.prefix).toBe(rawToken.slice(0, 14));

    const verified = await verifyApiToken(rawToken);
    expect(verified?.sub).toBe('cli-test-user');
    expect(await verifyApiToken('pg_live_invalid')).toBeNull();
  });

  it('freezes published snapshot independently from subsequent draft edits', async () => {
    const form = await createForm(
      {
        title: 'Live V1',
        description: '',
        blocks: [{ id: '1', key: 'name', type: 'text', label: 'Name' }],
        clientScript: '',
        serverScript: 'function onSubmit() { return { v: 1 }; }',
      },
      { ownerId: 'cli-test-user' }
    );
    createdFormIds.push(form.id);

    const pubRes = await publishRoute(
      new Request(`http://localhost/api/forms/${form.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish' }),
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(pubRes.status).toBe(200);

    // Edit draft to V2
    await updateForm(form.id, {
      title: 'Draft V2',
      serverScript: 'function onSubmit() { return { v: 2 }; }',
    });

    const reloaded = await getFormById(form.id);
    expect(reloaded?.title).toBe('Draft V2');
    expect(reloaded?.publishedSnapshot?.title).toBe('Live V1');
    expect(reloaded?.publishedSnapshot?.serverScript).toContain('v: 1');
  });

  it('pulls, edits, tests offline fixtures, and pushes+publishes via @pergunta/cli', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pergunta-cli-'));
    tempDirs.push(tmpDir);

    const mockRemoteForm = {
      id: 'f-cli-1',
      slug: 'ci-demo',
      title: 'CI Demo Form',
      description: 'Demo',
      blocks: [{ id: 'b1', key: 'email', type: 'email', label: 'Email' }],
      theme: {},
      clientScript: 'function onLoad(form) {}',
      serverScript: 'function onSubmit({ values }) { return { ok: true, email: values.email }; }',
      fixtures: [{ id: 'fx1', name: 'valid', values: { email: 'a@b.eu' }, expectOutputKeys: ['ok'] }],
      scriptConfig: { allowedDomains: [], secrets: { MUST_STRIP: 'secret' } },
      emailConfig: {},
    };

    const calls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/api/forms') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ forms: [mockRemoteForm] }), { status: 200 });
      }
      if (url.endsWith('/api/forms/f-cli-1') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ form: mockRemoteForm }), { status: 200 });
      }
      if (url.endsWith('/api/forms/f-cli-1/publish') && init?.method === 'POST') {
        return new Response(JSON.stringify({ form: mockRemoteForm }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const pulled = await pullForms({
      baseUrl: 'https://pergunta.eu',
      token: 'pg_live_test',
      outDir: tmpDir,
      slug: undefined,
      fetchImpl: mockFetch,
    });
    expect(pulled).toHaveLength(1);

    const pulledJson = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'ci-demo', 'form.json'), 'utf8')
    );
    expect(pulledJson.scriptConfig.secrets).toBeUndefined();

    const testSummary = await runLocalFixtureTests({
      inDir: tmpDir,
      slug: undefined,
      baseUrl: undefined,
      token: undefined,
    });
    expect(testSummary.passed).toBe(1);
    expect(testSummary.failed).toBe(0);

    const pushed = await pushForms({
      baseUrl: 'https://pergunta.eu',
      token: 'pg_live_test',
      inDir: tmpDir,
      slug: undefined,
      publish: true,
      fetchImpl: mockFetch,
    });
    expect(pushed[0]).toMatchObject({
      slug: 'ci-demo',
      action: 'updated',
      published: true,
    });
    expect(calls).toContain('POST https://pergunta.eu/api/forms/f-cli-1/publish');
  });

  it('validates EU VAT numbers via VIES (including ctx.vies inside QuickJS WASM) with reverse-charge calculation', async () => {
    const mockViesFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          isValid: true,
          name: 'ACME NV',
          address: 'Brussels, BE',
          requestDate: '2026-12-19',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    const invalid = await checkEuViesVat('NOT-A-VAT', {
      sellerCountry: 'NL',
      fetchImpl: mockViesFetch,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.reverseChargeEligible).toBe(false);

    const crossBorder = await checkEuViesVat('BE 0403.019.261', {
      sellerCountry: 'NL',
      fetchImpl: mockViesFetch,
    });
    expect(crossBorder).toMatchObject({
      ok: true,
      valid: true,
      countryCode: 'BE',
      vatNumber: '0403019261',
      reverseChargeEligible: true,
      effectiveVatRate: 0,
    });

    const domestic = await checkEuViesVat('BE0403019261', {
      sellerCountry: 'BE',
      fetchImpl: mockViesFetch,
    });
    expect(domestic.reverseChargeEligible).toBe(false);
    expect(domestic.effectiveVatRate).toBe(21);

    // Works inside QuickJS WASM server.js via ctx.vies.checkVat()
    const scriptRes = await runServerScriptAsync(
      `
      async function onSubmit({ values, ctx }) {
        const res = await ctx.vies.checkVat(values.vat, { sellerCountry: 'NL' });
        return { valid: res.valid, reverseCharge: res.reverseChargeEligible, vatRate: res.effectiveVatRate };
      }
      `,
      {
        values: { vat: 'BE 0403.019.261' },
        formMeta: { id: 'f1', slug: 's', title: 'T', description: '' },
      },
      { fetchImpl: mockViesFetch }
    );
    expect(scriptRes.ok).toBe(true);
    expect(scriptRes.output).toEqual({
      valid: true,
      reverseCharge: true,
      vatRate: 0,
    });
  });

  it('generates valid EU reverse-charge PDF invoice and attaches it to respondent receipt emails', async () => {
    const form = await createForm(
      {
        title: 'EU B2B Summit Ticket',
        description: '',
        blocks: [
          { id: 'n', key: 'name', type: 'text', label: 'Name' },
          { id: 'e', key: 'email', type: 'email', label: 'Email' },
        ],
        clientScript: '',
        serverScript: '',
        scriptConfig: {
          allowedDomains: [],
          secrets: { RESEND_API_KEY: 're_test_pdf' },
        },
        emailConfig: {
          provider: 'resend',
          from: 'Billing <billing@pergunta.eu>',
          respondentReceipt: {
            enabled: true,
            to: '{{ values.email }}',
            subject: 'Invoice {{ result.referenceCode }}',
            body: 'Attached is your invoice.',
            attachPdfReceipt: true,
          },
        },
      },
      { ownerId: 'cli-test-user' }
    );
    createdFormIds.push(form.id);

    const submission = await createSubmission({
      formId: form.id,
      values: {
        name: 'Ada Lovelace',
        email: 'ada@acme.be',
        company: 'ACME NV',
        vatNumber: 'BE0403019261',
      },
      serverOutput: {
        referenceCode: 'INV-2026-0099',
        subtotal: 100,
        total: 100,
        reverseCharge: true,
      },
      paymentStatus: 'paid',
      paymentAmountCents: 10000,
      paymentCurrency: 'EUR',
    });

    const { buffer, filename } = await generateSubmissionInvoicePdf({
      form,
      submission,
    });
    expect(filename).toBe('invoice-inv-2026-0099.pdf');
    expect(buffer.subarray(0, 7).toString('utf8')).toBe('%PDF-1.');

    // Public download via valid HMAC token succeeds
    const dlToken = signInvoiceDownloadToken(form.id, submission.id);
    const pdfRes = await invoicePdfRoute(
      new Request(
        `http://localhost/api/forms/${form.id}/submissions/${submission.id}/invoice.pdf?downloadToken=${dlToken}`
      ),
      { params: Promise.resolve({ id: form.id, submissionId: submission.id }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');

    // Auto-attachment on respondentReceipt email
    let capturedAttachmentCount = 0;
    let capturedFilename = '';
    const mockResend = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      capturedAttachmentCount = payload.attachments?.length ?? 0;
      capturedFilename = payload.attachments?.[0]?.filename ?? '';
      return new Response(JSON.stringify({ id: 'msg_pdf_1' }), { status: 200 });
    };

    const deliveries = await dispatchFormEmails({
      form,
      submission,
      serverOutput: submission.serverOutput,
      fetchImpl: mockResend as typeof fetch,
    });
    expect(deliveries[0].ok).toBe(true);
    expect(capturedAttachmentCount).toBe(1);
    expect(capturedFilename).toBe('invoice-inv-2026-0099.pdf');
  });
});
