import { describe, expect, it } from 'vitest';
import {
  computeDerivedValues,
  evaluateVisibility,
  runClientHook,
} from '@/lib/engine';
import { runServerScript } from '@/lib/engine/server-runner';
import { FORM_TEMPLATES, getTemplateById } from '@/lib/templates';
import { formInputSchema } from '@/lib/types';

describe('FORM_TEMPLATES', () => {
  it('provides all 4 curated templates and validates every template with formInputSchema', () => {
    expect(FORM_TEMPLATES.map((t) => t.id)).toEqual([
      'blank',
      'event-ticket-vat',
      'saas-quote',
      'bug-triage',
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
});
