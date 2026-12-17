import { describe, expect, it } from 'vitest';
import { SHOWCASE_BLOCKS, SHOWCASE_CLIENT_SCRIPT, SHOWCASE_SERVER_SCRIPT } from '@/db/seed';
import {
  buildOnChangeStub,
  extractFieldSchemas,
  extractServerActionNames,
  findKeyReferences,
  generateTypedExport,
  getSchemaCompletions,
  lintFormScript,
} from '@/lib/script-intellisense';
import { SCRIPT_RECIPES } from '@/lib/script-recipes';

describe('schema-driven script intellisense, linter, codegen, and recipes', () => {
  describe('extractFieldSchemas', () => {
    it('extracts typed field schemas from SHOWCASE_BLOCKS and excludes display-only blocks', () => {
      const schemas = extractFieldSchemas(SHOWCASE_BLOCKS);
      const keys = schemas.map((s) => s.key);

      expect(keys).toEqual([
        'contactName',
        'email',
        'attendees',
        'totalWithVat',
        'needInvoice',
        'vatNumber',
        'utm_source',
      ]);

      const contact = schemas.find((s) => s.key === 'contactName');
      expect(contact).toMatchObject({
        type: 'text',
        tsType: 'string',
        required: true,
      });

      const needInvoice = schemas.find((s) => s.key === 'needInvoice');
      expect(needInvoice).toMatchObject({
        type: 'checkbox',
        tsType: 'boolean',
        required: false,
      });

      const attendees = schemas.find((s) => s.key === 'attendees');
      expect(attendees?.children).toHaveLength(2);
      expect(attendees?.tsType).toContain("dietary?: 'None' | 'Vegetarian' | 'Vegan' | 'Gluten-Free'");
      expect(attendees?.tsType).toContain('name: string');
    });
  });

  describe('getSchemaCompletions', () => {
    it('completes form.values.<prefix> in client mode and values.<prefix> in server mode', () => {
      const clientAll = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: '',
        beforeCursor: 'if (form.values.',
      });
      expect(clientAll).not.toBeNull();
      expect(clientAll?.fromOffset).toBe('if (form.values.'.length);
      expect(clientAll?.items.map((i) => i.label)).toContain('vatNumber');
      expect(clientAll?.items.map((i) => i.label)).toContain('attendees');

      const clientFiltered = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'vat',
        beforeCursor: 'form.values.vat',
      });
      expect(clientFiltered?.fromOffset).toBe('form.values.'.length);
      expect(clientFiltered?.items[0]?.label).toBe('vatNumber');
      expect(clientFiltered?.items[0]?.detail).toBe('string');
      expect(clientFiltered?.items.map((i) => i.label)).toEqual([
        'vatNumber',
        'totalWithVat',
      ]);

      const serverFiltered = getSchemaCompletions(SHOWCASE_BLOCKS, 'server', {
        prefix: 'em',
        beforeCursor: 'const x = values.em',
      });
      expect(serverFiltered?.fromOffset).toBe('const x = values.'.length);
      expect(serverFiltered?.items.map((i) => i.label)).toEqual(['email']);
    });

    it('completes form.* client API methods and string key arguments', () => {
      const formMethods = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'set',
        beforeCursor: '  form.set',
      });
      expect(formMethods).not.toBeNull();
      expect(formMethods?.fromOffset).toBe('  form.'.length);
      const labels = formMethods?.items.map((i) => i.label) ?? [];
      expect(labels).toEqual(
        expect.arrayContaining([
          'setValue',
          'setOptions',
          'setError',
          'setHidden',
          'setDisabled',
          'setRequired',
          'setLabel',
          'setHint',
          'setLoading',
        ])
      );

      const allFormApi = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: '',
        beforeCursor: 'form.',
      });
      expect(allFormApi?.items.map((i) => i.label)).toContain('toast');
      expect(allFormApi?.items.map((i) => i.label)).toContain('values');
      expect(allFormApi?.items.map((i) => i.label)).toContain('callAction');

      const setErrorKey = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'va',
        beforeCursor: "form.setError('va",
      });
      expect(setErrorKey?.fromOffset).toBe("form.setError('".length);
      expect(setErrorKey?.items[0]?.label).toBe('vatNumber');
      expect(setErrorKey?.items.map((i) => i.label)).toEqual([
        'vatNumber',
        'totalWithVat',
      ]);

      const setHiddenKey = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'head',
        beforeCursor: 'form.setHidden("head',
      });
      expect(setHiddenKey?.items.map((i) => i.label)).toContain('heading');

      const fieldKeyCompare = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'need',
        beforeCursor: "if (fieldKey === 'need",
      });
      expect(fieldKeyCompare?.items.map((i) => i.label)).toEqual(['needInvoice']);
    });

    it('completes formMeta.* and ctx.* in server mode and returns null outside triggers', () => {
      const meta = getSchemaCompletions(SHOWCASE_BLOCKS, 'server', {
        prefix: '',
        beforeCursor: 'const s = formMeta.',
      });
      expect(meta?.items.map((i) => i.label)).toEqual([
        'id',
        'slug',
        'title',
        'description',
      ]);

      const ctx = getSchemaCompletions(SHOWCASE_BLOCKS, 'server', {
        prefix: '',
        beforeCursor: 'await ctx.',
      });
      expect(ctx?.items.map((i) => i.label)).toEqual(['secrets', 'fetch']);

      const none = getSchemaCompletions(SHOWCASE_BLOCKS, 'client', {
        prefix: 'const',
        beforeCursor: 'const x = 123',
      });
      expect(none).toBeNull();
    });

    it('extracts server action names and autocompletes form.callAction("...") in client mode', () => {
      const serverScript = `
        // comment with fake actions = { bogus() {} }
        const actions = {
          async loadCountries(_p, ctx) {
            const nested = { innerKey: 1, otherInner: 2 };
            return [nested];
          },
          lookupPostalCode: async ({ postalCode }, ctx) => {
            return { city: 'Brussels', state: 'Capital' };
          },
          verifyVat: function(params) {
            return { ok: true };
          },
          'check-zip'(params) {
            return params;
          },
        };

        async function action_legacyPing(params) {
          return 'pong';
        }
      `;

      const extracted = extractServerActionNames(serverScript);
      expect(extracted).toEqual([
        'loadCountries',
        'lookupPostalCode',
        'verifyVat',
        'check-zip',
        'legacyPing',
      ]);
      expect(extracted).not.toContain('innerKey');
      expect(extracted).not.toContain('city');
      expect(extracted).not.toContain('bogus');

      const allActions = getSchemaCompletions(
        SHOWCASE_BLOCKS,
        'client',
        { prefix: '', beforeCursor: "await form.callAction('" },
        serverScript
      );
      expect(allActions?.fromOffset).toBe("await form.callAction('".length);
      expect(allActions?.items.map((i) => i.label)).toEqual([
        'loadCountries',
        'lookupPostalCode',
        'verifyVat',
        'check-zip',
        'legacyPing',
      ]);

      const filtered = getSchemaCompletions(
        SHOWCASE_BLOCKS,
        'client',
        { prefix: 'look', beforeCursor: 'await form.callAction("look' },
        serverScript
      );
      expect(filtered?.items.map((i) => i.label)).toEqual(['lookupPostalCode']);
    });
  });

  describe('lintFormScript', () => {
    it('reports zero diagnostics for valid showcase client and server scripts', () => {
      expect(
        lintFormScript(SHOWCASE_CLIENT_SCRIPT, SHOWCASE_BLOCKS, 'client')
      ).toEqual([]);
      expect(
        lintFormScript(SHOWCASE_SERVER_SCRIPT, SHOWCASE_BLOCKS, 'server')
      ).toEqual([]);
    });

    it('detects syntax errors without executing code', () => {
      let sideEffect = false;
      (globalThis as Record<string, unknown>).__lintSideEffect = () => {
        sideEffect = true;
      };
      try {
        const diags = lintFormScript(
          '__lintSideEffect(); function broken( {',
          SHOWCASE_BLOCKS,
          'client'
        );
        expect(sideEffect).toBe(false);
        expect(diags.some((d) => d.severity === 'error' && /Syntax error/i.test(d.message))).toBe(
          true
        );
      } finally {
        delete (globalThis as Record<string, unknown>).__lintSideEffect;
      }
    });

    it('warns on unknown field keys with Levenshtein typo suggestions and avoids JS builtin false positives', () => {
      const code = `
        function onChange(fieldKey, value, form) {
          if (fieldKey === 'vatNmber') {
            form.setError('vatNmber', 'bad');
          }
          const x = form.values.emial;
          const okBuiltins = [
            form.values.attendees.length,
            form.values.attendees.map((a) => a.name).filter(Boolean).join(','),
            String(form.values.contactName || '').trim().toString(),
            form.values.hasOwnProperty('email'),
          ];
          return [x, okBuiltins];
        }
      `;
      const diags = lintFormScript(code, SHOWCASE_BLOCKS, 'client');
      const messages = diags.map((d) => d.message);

      expect(messages.filter((m) => m.includes('Did you mean "vatNumber"?'))).toHaveLength(2);
      expect(messages.some((m) => m.includes('Unknown field key "emial"') && m.includes('Did you mean "email"?'))).toBe(
        true
      );
      expect(messages.some((m) => m.includes('length') || m.includes('hasOwnProperty'))).toBe(
        false
      );
    });

    it('flags sandbox-blocked globals and escape patterns while allowing ctx.fetch', () => {
      const clientBad = `
        function onLoad(form) {
          const a = window.location;
          const b = document.cookie;
          const c = localStorage.getItem('x');
          const d = sessionStorage.getItem('y');
          const e = ({}).__proto__;
          const f = ({}).constructor.constructor('return 1');
          return [a, b, c, d, e, f];
        }
      `;
      const clientDiags = lintFormScript(clientBad, SHOWCASE_BLOCKS, 'client');
      expect(clientDiags.some((d) => d.message.includes('"window"'))).toBe(true);
      expect(clientDiags.some((d) => d.message.includes('"document"'))).toBe(true);
      expect(clientDiags.some((d) => d.message.includes('"localStorage"'))).toBe(true);
      expect(clientDiags.some((d) => d.message.includes('"sessionStorage"'))).toBe(true);
      expect(clientDiags.some((d) => d.severity === 'error' && d.message.includes('__proto__'))).toBe(
        true
      );
      expect(
        clientDiags.some(
          (d) => d.severity === 'error' && d.message.includes('constructor.constructor')
        )
      ).toBe(true);

      const serverGood = `
        async function onSubmit({ values, formMeta, ctx }) {
          const res = await ctx.fetch('https://api.example.com/hook', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + ctx.secrets.TOKEN },
            body: JSON.stringify({ email: values.email, slug: formMeta.slug }),
          });
          return await res.json();
        }
      `;
      expect(lintFormScript(serverGood, SHOWCASE_BLOCKS, 'server')).toEqual([]);

      const serverBad = `
        function onSubmit() {
          const env = process.env;
          const mod = require('fs');
          return { env, mod, f: fs };
        }
      `;
      const serverDiags = lintFormScript(serverBad, SHOWCASE_BLOCKS, 'server');
      expect(serverDiags.some((d) => d.message.includes('"process"'))).toBe(true);
      expect(serverDiags.some((d) => d.message.includes('"require"'))).toBe(true);
      expect(serverDiags.some((d) => d.message.includes('"fs"'))).toBe(true);
    });

    it('warns when form.callAction references an unknown server action and suggests closest match', () => {
      const serverScript = `
        const actions = {
          async loadCountries() { return []; },
          async lookupPostalCode() { return {}; },
        };
      `;

      const validClient = `
        async function onLoad(form) {
          await form.callAction('loadCountries');
          await form.callAction('lookupPostalCode', { postalCode: '90210' });
        }
      `;
      expect(
        lintFormScript(validClient, SHOWCASE_BLOCKS, 'client', serverScript)
      ).toEqual([]);

      const typoClient = `
        async function onLoad(form) {
          await form.callAction('lookupPostalCod');
          await form.callAction('completelyMissing');
        }
      `;
      const diags = lintFormScript(
        typoClient,
        SHOWCASE_BLOCKS,
        'client',
        serverScript
      );
      expect(diags).toHaveLength(2);
      expect(diags[0]?.severity).toBe('warning');
      expect(diags[0]?.message).toContain('lookupPostalCod');
      expect(diags[0]?.message).toContain('Did you mean "lookupPostalCode"?');
      expect(diags[1]?.severity).toBe('warning');
      expect(diags[1]?.message).toContain('completelyMissing');
    });
  });

  describe('generateTypedExport, findKeyReferences, buildOnChangeStub, SCRIPT_RECIPES', () => {
    it('generates TypeScript interface, Zod schema, fetch snippet, and curl command', () => {
      const exported = generateTypedExport({
        id: 'form-123',
        slug: 'event-ticket-vat-checkout',
        title: 'Event Ticket & VAT Checkout',
        blocks: SHOWCASE_BLOCKS,
      });

      expect(exported.typescript).toContain("export type FieldKey = 'contactName'");
      expect(exported.typescript).toContain('export interface FormValues');
      expect(exported.typescript).toContain('contactName: string;');
      expect(exported.typescript).toContain('needInvoice?: boolean;');
      expect(exported.zod).toContain("import { z } from 'zod';");
      expect(exported.zod).toContain('export const submissionSchema = z.object({');
      expect(exported.zod).toContain('email: z.string().email(),');
      expect(exported.fetchSnippet).toContain("fetch('/api/forms/form-123/submit'");
      expect(exported.curlSnippet).toContain('curl -X POST http://localhost:3000/api/forms/form-123/submit');
    });

    it('finds exact line and character spans for key references and generates clean onChange stubs', () => {
      const refs = findKeyReferences(SHOWCASE_CLIENT_SCRIPT, 'vatNumber');
      expect(refs.length).toBeGreaterThanOrEqual(4);
      for (const ref of refs) {
        expect(SHOWCASE_CLIENT_SCRIPT.slice(ref.from, ref.to)).toBe('vatNumber');
        expect(ref.line).toBeGreaterThanOrEqual(1);
      }

      const vatBlock = SHOWCASE_BLOCKS.find((b) => b.key === 'vatNumber')!;
      const stub = buildOnChangeStub(vatBlock);
      expect(stub).toContain("if (fieldKey === 'vatNumber')");
    });

    it('provides 11 valid script recipes (6 client, 5 server) with zero syntax errors', () => {
      expect(SCRIPT_RECIPES).toHaveLength(11);
      expect(SCRIPT_RECIPES.filter((r) => r.mode === 'client')).toHaveLength(6);
      expect(SCRIPT_RECIPES.filter((r) => r.mode === 'server')).toHaveLength(5);
      expect(SCRIPT_RECIPES.some((r) => r.id === 'address-lookup-action')).toBe(
        true
      );
      expect(SCRIPT_RECIPES.some((r) => r.id === 'server-actions-fetch')).toBe(
        true
      );

      for (const recipe of SCRIPT_RECIPES) {
        const diags = lintFormScript(recipe.code, [], recipe.mode);
        const errors = diags.filter((d) => d.severity === 'error');
        expect(errors, `recipe ${recipe.id} should have no syntax/sandbox errors`).toEqual([]);
      }
    });
  });
});
