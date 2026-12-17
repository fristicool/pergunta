import { describe, expect, it } from 'vitest';
import {
  computeDerivedValues,
  evaluateVisibility,
  runClientHook,
  runClientHookAsync,
} from '@/lib/engine';
import {
  runServerActionAsync,
  runServerScript,
} from '@/lib/engine/server-runner';
import { lintFormScript } from '@/lib/script-intellisense';
import { FORM_TEMPLATES, getTemplateById } from '@/lib/templates';
import { formInputSchema } from '@/lib/types';

describe('FORM_TEMPLATES', () => {
  it('provides all 5 curated templates and validates every template with formInputSchema', () => {
    expect(FORM_TEMPLATES.map((t) => t.id)).toEqual([
      'blank',
      'event-ticket-vat',
      'saas-quote',
      'bug-triage',
      'address-lookup',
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

  it('executes saas-quote computed formulas, visibility, client hooks, and deterministic QT-ref server script', () => {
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
    const first = runServerScript(saas.form.serverScript, serverInput);
    const second = runServerScript(saas.form.serverScript, serverInput);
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

  it('executes bug-triage client priority warning and deterministic BUG-ref + SLA server script', () => {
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
    const first = runServerScript(bug.form.serverScript, serverInput);
    const second = runServerScript(bug.form.serverScript, serverInput);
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
    const first = runServerScript(addr.form.serverScript, submitInput);
    const second = runServerScript(addr.form.serverScript, submitInput);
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
});
