import { afterEach, describe, expect, it } from 'vitest';
import { buildClientSandboxSrcdoc } from '@/lib/engine/client-sandbox-iframe';
import { evaluateExpression } from '@/lib/engine/expression';
import {
  isPrivateOrLoopbackHost,
  runServerScriptAsync,
  validateOutboundUrl,
} from '@/lib/engine/server-runner';

const META = {
  id: 'sec-test',
  slug: 'sec-test',
  title: 'Security Test Form',
  description: '',
};

describe('QuickJS WASM sandbox adversarial security tests', () => {
  const prevPrivateEnv = process.env.PERGUNTA_ALLOW_PRIVATE_FETCH;

  afterEach(() => {
    if (prevPrivateEnv === undefined) {
      delete process.env.PERGUNTA_ALLOW_PRIVATE_FETCH;
    } else {
      process.env.PERGUNTA_ALLOW_PRIVATE_FETCH = prevPrivateEnv;
    }
  });

  it('cannot escape to Node host globals even with computed constructor strings bypassing regex filters', async () => {
    const script = `
      function onSubmit() {
        const k = 'con' + 'structor';
        const fn = ({})[k][k];
        const hasProcess = fn('return typeof process')();
        const hasRequire = fn('return typeof require')();
        const hasFs = fn('return typeof fs')();
        return { hasProcess, hasRequire, hasFs };
      }
    `;
    const res = await runServerScriptAsync(script, {
      values: {},
      formMeta: META,
    });
    expect(res.ok).toBe(true);
    expect(res.output).toEqual({
      hasProcess: 'undefined',
      hasRequire: 'undefined',
      hasFs: 'undefined',
    });
  });

  it('isolates prototype mutations from host V8 and subsequent QuickJS runs', async () => {
    const mutateRes = await runServerScriptAsync(
      `
      function onSubmit() {
        const protoKey = '__pro' + 'to__';
        const obj = {};
        obj[protoKey].pwned = 'YES';
        return { local: ({}).pwned };
      }
      `,
      { values: {}, formMeta: META }
    );
    expect(mutateRes.ok).toBe(true);
    expect(({} as Record<string, unknown>).pwned).toBeUndefined();

    const followUp = await runServerScriptAsync(
      `function onSubmit() { return { leaked: typeof ({}).pwned }; }`,
      { values: {}, formMeta: META }
    );
    expect(followUp.ok).toBe(true);
    expect(followUp.output).toEqual({ leaked: 'undefined' });
  });

  it('terminates synchronous infinite loops via QuickJS interrupt handler', async () => {
    const res = await runServerScriptAsync(
      `function onSubmit() { while (true) {} }`,
      { values: {}, formMeta: META },
      { timeoutMs: 120 }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/timed out/i);
  });

  it('terminates async microtask infinite loops without hanging the event loop', async () => {
    const res = await runServerScriptAsync(
      `
      async function onSubmit() {
        let i = 0;
        while (true) {
          i += 1;
          await Promise.resolve();
        }
      }
      `,
      { values: {}, formMeta: META },
      { timeoutMs: 150 }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/timed out/i);
  });

  it('catches memory exhaustion bombs inside the 32 MB QuickJS WASM limit without crashing Node', async () => {
    const res = await runServerScriptAsync(
      `
      function onSubmit() {
        const arr = [];
        for (let i = 0; i < 10000; i++) {
          arr.push('A'.repeat(100000));
        }
        return { len: arr.length };
      }
      `,
      { values: {}, formMeta: META },
      { memoryLimitBytes: 16 * 1024 * 1024, timeoutMs: 1000 }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/out of memory|timed out/i);
  });

  it('blocks private, loopback, metadata, and IPv4-mapped IPv6 addresses even if listed in allowedDomains', () => {
    delete process.env.PERGUNTA_ALLOW_PRIVATE_FETCH;

    const blockedHosts = [
      'localhost',
      'sub.localhost',
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.4',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
    ];
    for (const host of blockedHosts) {
      expect(isPrivateOrLoopbackHost(host), `expected ${host} blocked`).toBe(
        true
      );
    }

    expect(
      validateOutboundUrl('http://127.0.0.1:8080/secret', ['127.0.0.1'], 'fetch')
        .ok
    ).toBe(false);
    expect(
      validateOutboundUrl(
        'http://[::ffff:7f00:1]/latest/meta-data/',
        ['::ffff:7f00:1'],
        'fetch'
      ).ok
    ).toBe(false);
  });

  it('blocks DNS rebinding to private/metadata IPs during ctx.fetch()', async () => {
    let fetchCalled = false;
    const mockFetch: typeof fetch = async () => {
      fetchCalled = true;
      return new Response('secret-metadata', { status: 200 });
    };

    const res = await runServerScriptAsync(
      `
      async function onSubmit({ ctx }) {
        const r = await ctx.fetch('https://evil.example.com/hook');
        return { text: await r.text() };
      }
      `,
      {
        values: {},
        formMeta: META,
        scriptConfig: { allowedDomains: ['evil.example.com'], secrets: {} },
      },
      {
        fetchImpl: mockFetch,
        lookupImpl: async () => [{ address: '169.254.169.254', family: 4 }],
      }
    );

    expect(fetchCalled).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/private or loopback/i);
  });

  it('blocks HTTP 302 redirects from an allowlisted domain to cloud metadata or unallowlisted hosts', async () => {
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      return new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      });
    };

    const res = await runServerScriptAsync(
      `
      async function onSubmit({ ctx }) {
        const r = await ctx.fetch('https://api.example.com/redir');
        return { text: await r.text() };
      }
      `,
      {
        values: {},
        formMeta: META,
        scriptConfig: { allowedDomains: ['api.example.com'], secrets: {} },
      },
      { fetchImpl: mockFetch }
    );

    expect(calledUrls).toEqual(['https://api.example.com/redir']);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/private or loopback/i);
  });

  it('blocks computed-key constructor/proto RCE escapes and deletes host bridge globals', async () => {
    const astEscapes = [
      "(() => {})['con' + 'structor']('return process.env')()",
      "({})['con' + 'structor']",
      "values['__pro' + 'to__']",
      "values['proto' + 'type']",
      'Math["constructor"]',
      'JSON.stringify({ a: 1 }).constructor',
      'String.constructor',
    ];
    for (const expr of astEscapes) {
      const res = evaluateExpression(expr, { a: 1 });
      expect(res.ok, `AST evaluator must block: ${expr}`).toBe(false);
    }

    const qjsRes = await runServerScriptAsync(
      `
        async function onSubmit() {
          return {
            hasHostDone: typeof __hostDone,
            hasHostFetch: typeof __hostFetch,
            hasSecretsJson: typeof __secretsJson,
          };
        }
      `,
      {
        values: {},
        formMeta: META,
        scriptConfig: { allowedDomains: [], secrets: { SECRET: 'top-secret' } },
      }
    );
    expect(qjsRes.ok).toBe(true);
    expect(qjsRes.output).toEqual({
      hasHostDone: 'undefined',
      hasHostFetch: 'undefined',
      hasSecretsJson: 'undefined',
    });
  });

  it('builds an opaque-origin client sandbox iframe srcdoc with strict CSP', () => {
    const srcdoc = buildClientSandboxSrcdoc();
    expect(srcdoc).toContain("default-src 'none'");
    expect(srcdoc).toContain("connect-src 'none'");
    expect(srcdoc).toContain("frame-src 'none'");
    expect(srcdoc).toContain("form-action 'none'");
    expect(srcdoc).toContain("img-src 'none'");
    expect(srcdoc).toContain('pergunta-client-sandbox');
  });
});
