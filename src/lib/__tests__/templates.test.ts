import { describe, expect, it } from 'vitest';
import {
  computeDerivedValues,
  evaluateVisibility,
  runClientHook,
  runClientHookAsync,
} from '@/lib/engine';
import {
  createInMemoryKvAdapter,
  runBeforeLoadAsync,
  runServerActionAsync,
  runServerScript,
  runServerScriptAsync,
} from '@/lib/engine/server-runner';
import { lintFormScript } from '@/lib/script-intellisense';
import { FORM_TEMPLATES, getTemplateById } from '@/lib/templates';
import { formInputSchema } from '@/lib/types';

describe('FORM_TEMPLATES', () => {
  it('provides all 6 curated templates and validates every template with formInputSchema', () => {
    expect(FORM_TEMPLATES.map((t) => t.id)).toEqual([
      'blank',
      'event-ticket-vat',
      'saas-quote',
      'bug-triage',
      'address-lookup',
      'pro-workshop-checkout',
    ]);

    for (const template of FORM_TEMPLATES) {
      expect(getTemplateById(template.id)).toBe(template);
      const parsed = formInputSchema.safeParse({
        ...template.form,
        slug: `${template.form.slugPrefix}-test`,
      });
      expect(parsed.success, `Template ${template.id} failed schema validation`).toBe(
        true
      );
    }

    expect(getTemplateById('does-not-exist')).toBeUndefined();
  });

  it('executes saas-quote computed formulas, visibility, client hooks, and deterministic QT-ref server script', async () => {
    const saas = getTemplateById('saas-quote')!;
    const enterpriseNotes = saas.form.blocks.find(
      (b) => b.key === 'enterpriseNotes'
    );
    expect(enterpriseNotes?.type).toBe('textarea');
    expect(
      evaluateVisibility(enterpriseNotes?.visibleIf, { plan: 'Growth' }).visible
    ).toBe(false);
    expect(
      evaluateVisibility(enterpriseNotes?.visibleIf, { plan: 'Enterprise' }).visible
    ).toBe(true);

    // Annual 20% discount calculation: Growth ($69) * 10 seats * 0.8 = 552.00/mo, 6624.00/yr
    const derived = computeDerivedValues(saas.form.blocks, {
      plan: 'Growth',
      seats: 10,
      annualBilling: true,
    });
    expect(derived.errors).toEqual({});
    expect(derived.values.monthlyTotal).toBe('552.00');
    expect(derived.values.annualTotal).toBe('6624.00');

    const changeRes = runClientHook(saas.form.clientScript, 'onChange', {
      values: { plan: 'Enterprise', seats: 25, annualBilling: true },
      fieldKey: 'plan',
      fieldValue: 'Enterprise',
    });
    expect(changeRes.error).toBeUndefined();
    expect(changeRes.logs.some((l) => l.args.join(' ').includes('Enterprise'))).toBe(
      true
    );

    const serverInput = {
      values: {
        companyName: 'Acme Corp',
        workEmail: 'buyer@acme.com',
        plan: 'Growth',
        seats: 10,
        annualBilling: true,
      },
      formMeta: {
        id: 'f-saas',
        slug: 'saas-pricing-quote',
        title: saas.form.title,
        description: saas.form.description,
      },
    };
    const first = await runServerScript(saas.form.serverScript, serverInput);
    const second = await runServerScript(saas.form.serverScript, serverInput);
    expect(first.ok).toBe(true);
    expect(first.output).toMatchObject({
      plan: 'Growth',
      seats: 10,
      annualBilling: true,
      discountPercent: 20,
      monthlyTotal: 552,
      annualTotal: 6624,
    });
    expect(first.output?.quoteReference).toMatch(/^QT-[0-9A-F]{8}$/);
    expect(first.output?.quoteReference).toBe(second.output?.quoteReference);
  });

  it('executes bug-triage client priority warning and deterministic BUG-ref + SLA server script', async () => {
    const bug = getTemplateById('bug-triage')!;
    const hiddenKeys = bug.form.blocks
      .filter((b) => b.type === 'hidden')
      .map((b) => b.key);
    expect(hiddenKeys).toEqual(['appVersion', 'source']);

    const warnChange = runClientHook(bug.form.clientScript, 'onChange', {
      values: { impact: 5 },
      fieldKey: 'impact',
      fieldValue: 5,
    });
    expect(warnChange.error).toBeUndefined();
    expect(warnChange.logs.some((l) => l.level === 'warn')).toBe(true);

    const derived = computeDerivedValues(bug.form.blocks, { impact: 4 });
    expect(derived.errors).toEqual({});
    expect(String(derived.values.priority)).toContain('P1');

    const serverInput = {
      values: {
        title: 'Checkout crashes on Safari',
        steps: '1. Open checkout\n2. Click pay',
        impact: 4,
        firstObserved: '2026-05-01',
        appVersion: '2.4.1',
        source: 'cli',
      },
      formMeta: {
        id: 'f-bug',
        slug: 'bug-report-triage',
        title: bug.form.title,
        description: bug.form.description,
      },
    };
    const first = await runServerScript(bug.form.serverScript, serverInput);
    const second = await runServerScript(bug.form.serverScript, serverInput);
    expect(first.ok).toBe(true);
    expect(first.output).toMatchObject({
      priority: 'P1',
      sla: '8 hours',
      impact: 4,
      appVersion: '2.4.1',
      source: 'cli',
    });
    expect(first.output?.triageId).toMatch(/^BUG-[0-9A-F]{8}$/);
    expect(first.output?.triageId).toBe(second.output?.triageId);
  });

  it('executes address-lookup template actions, client callAction flow, linting, and deterministic ADDR-ref server script', async () => {
    const addr = getTemplateById('address-lookup')!;
    expect(addr.category).toBe('Developer');
    expect(addr.icon).toBe('📍');
    expect(addr.form.scriptConfig).toEqual({
      allowedDomains: ['api.zippopotam.us'],
      secrets: {},
    });

    // Zero lint diagnostics across clientScript (with serverScript actions) and serverScript
    expect(
      lintFormScript(
        addr.form.clientScript,
        addr.form.blocks,
        'client',
        addr.form.serverScript
      )
    ).toEqual([]);
    expect(
      lintFormScript(addr.form.serverScript, addr.form.blocks, 'server')
    ).toEqual([]);

    const formMeta = {
      id: 'f-addr',
      slug: 'live-address-lookup',
      title: addr.form.title,
      description: addr.form.description,
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.zippopotam.us/us/90210') {
        return new Response(
          JSON.stringify({
            'post code': '90210',
            country: 'United States',
            places: [{ 'place name': 'Beverly Hills', state: 'California' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const bridgeCallAction = async (
      actionName: string,
      params?: Record<string, unknown>
    ) => {
      const res = await runServerActionAsync(
        addr.form.serverScript,
        {
          action: actionName,
          params,
          formMeta,
          scriptConfig: addr.form.scriptConfig,
        },
        { fetchImpl: mockFetch }
      );
      return {
        ok: res.ok,
        data: res.data,
        durationMs: res.durationMs,
        error: res.error,
        outboundRequests: res.outboundRequests,
      };
    };

    // 1. onLoad populates country options via loadCountries action
    const loadRes = await runClientHookAsync(addr.form.clientScript, 'onLoad', {
      values: {},
      callAction: bridgeCallAction,
    });
    expect(loadRes.error).toBeUndefined();
    expect(loadRes.optionsOverrides.country?.length).toBeGreaterThanOrEqual(5);
    expect(loadRes.values.country).toBe('us');
    expect(loadRes.actionCalls?.[0]).toMatchObject({
      action: 'loadCountries',
      ok: true,
    });

    // 2. onChange looks up postalCode via lookupPostalCode action and auto-fills city & state
    const changeRes = await runClientHookAsync(
      addr.form.clientScript,
      'onChange',
      {
        values: { country: 'us', postalCode: '90210' },
        fieldKey: 'postalCode',
        fieldValue: '90210',
        callAction: bridgeCallAction,
      }
    );
    expect(changeRes.error).toBeUndefined();
    expect(changeRes.values.city).toBe('Beverly Hills');
    expect(changeRes.values.state).toBe('California');
    expect(changeRes.fieldOverrides.postalCode?.loading).toBe(false);
    expect(changeRes.fieldOverrides.postalCode?.hint).toContain('Beverly Hills');
    expect(changeRes.toasts.some((t) => t.tone === 'success')).toBe(true);
    expect(changeRes.actionCalls?.[0]).toMatchObject({
      action: 'lookupPostalCode',
      ok: true,
    });

    // 3. onSubmit produces deterministic ADDR-XXXXXXXX confirmation code
    const submitInput = {
      values: {
        country: 'us',
        postalCode: '90210',
        city: 'Beverly Hills',
        state: 'California',
        street: '123 Rodeo Dr',
        notes: 'Leave at gate',
      },
      formMeta,
    };
    const first = await runServerScript(addr.form.serverScript, submitInput);
    const second = await runServerScript(addr.form.serverScript, submitInput);
    expect(first.ok).toBe(true);
    expect(first.output).toMatchObject({
      country: 'US',
      postalCode: '90210',
      city: 'Beverly Hills',
      state: 'California',
      street: '123 Rodeo Dr',
    });
    expect(first.output?.confirmationCode).toMatch(/^ADDR-[0-9A-F]{8}$/);
    expect(first.output?.confirmationCode).toBe(second.output?.confirmationCode);
  });

  it('executes pro-workshop-checkout template: SSR onBeforeLoad, KV inventory & sequential invoices, multi-step hooks, and zero lint diagnostics', async () => {
    const pro = getTemplateById('pro-workshop-checkout')!;
    expect(pro.icon).toBe('⚡');
    expect(pro.form.theme).toMatchObject({
      layout: 'doc',
      font: 'sans',
      accentColor: '#191919',
      submitLabel: 'Reserve seats',
    });

    // Zero lint diagnostics on both scripts
    expect(
      lintFormScript(
        pro.form.clientScript,
        pro.form.blocks,
        'client',
        pro.form.serverScript
      )
    ).toEqual([]);
    expect(
      lintFormScript(pro.form.serverScript, pro.form.blocks, 'server')
    ).toEqual([]);

    // Verify 2-column rowId, page_break, section, radio, slider, scale, signature, markdown, callout
    const rowNameBlocks = pro.form.blocks.filter((b) => b.rowId === 'row-name');
    expect(rowNameBlocks.map((b) => b.key)).toEqual(['firstName', 'lastName']);
    expect(pro.form.blocks.some((b) => b.type === 'callout')).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'page_break')).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'section' && b.collapsible)).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'slider')).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'scale')).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'signature')).toBe(true);
    expect(pro.form.blocks.some((b) => b.type === 'markdown')).toBe(true);

    // Computed total updates cleanly
    const derived = computeDerivedValues(pro.form.blocks, {
      ticketTier: 'vip',
      seats: 3,
    });
    expect(derived.errors).toEqual({});
    expect(derived.values.orderTotal).toBe('1047.00');

    // onStepChange blocks missing fields and focuses firstName
    const blockedStep = runClientHook(pro.form.clientScript, 'onStepChange', {
      values: { firstName: '', lastName: '', email: '' },
      fromStep: 0,
      toStep: 1,
    });
    expect(blockedStep.blocked).toBe(true);
    expect(blockedStep.errors.firstName).toBeTruthy();
    expect(blockedStep.uiCommands).toContainEqual({
      type: 'focus',
      key: 'firstName',
    });

    // onBeforeLoad hydrates default 12 seats from KV, then onSubmit decrements & issues INV-2026-0001
    const kv = createInMemoryKvAdapter();
    const formMeta = {
      id: 'f-pro',
      slug: 'pro-workshop-wizard',
      title: pro.form.title,
      description: pro.form.description,
    };

    const load1 = await runBeforeLoadAsync(
      pro.form.serverScript,
      { formMeta },
      { kvStore: kv }
    );
    expect(load1.ok).toBe(true);
    expect(load1.initialValues?.seatsLeft).toBe(12);

    const sub1 = await runServerScriptAsync(
      pro.form.serverScript,
      {
        values: {
          firstName: 'Ada',
          lastName: 'Lovelace',
          email: 'ada@example.com',
          ticketTier: 'vip',
          seats: 2,
          needCompanyBilling: true,
          companyName: 'Analytical Engines',
          vatNumber: 'be0123456789',
          experienceScore: 9,
          waiverSignature: 'data:image/png;base64,abc',
        },
        formMeta,
      },
      { kvStore: kv }
    );
    expect(sub1.ok).toBe(true);
    expect(sub1.output).toMatchObject({
      invoiceNumber: 'INV-2026-0001',
      seatsReserved: 2,
      seatsRemaining: 10,
      total: 698,
    });

    const load2 = await runBeforeLoadAsync(
      pro.form.serverScript,
      { formMeta },
      { kvStore: kv }
    );
    expect(load2.ok).toBe(true);
    expect(load2.initialValues?.seatsLeft).toBe(10);

    const sub2 = await runServerScriptAsync(
      pro.form.serverScript,
      {
        values: {
          firstName: 'Grace',
          lastName: 'Hopper',
          email: 'grace@example.com',
          ticketTier: 'standard',
          seats: 3,
        },
        formMeta,
      },
      { kvStore: kv }
    );
    expect(sub2.ok).toBe(true);
    expect(sub2.output).toMatchObject({
      invoiceNumber: 'INV-2026-0002',
      seatsReserved: 3,
      seatsRemaining: 7,
      total: 597,
    });
  });
});
