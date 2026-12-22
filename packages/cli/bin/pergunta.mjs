#!/usr/bin/env node
import { pullForms, pushForms, runLocalFixtureTests } from '../src/core.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--publish') {
      args.publish = true;
    } else if (token.startsWith('--')) {
      const raw = token.slice(2);
      const eqIdx = raw.indexOf('=');
      if (eqIdx !== -1) {
        const key = raw.slice(0, eqIdx);
        args[key] = raw.slice(eqIdx + 1);
      } else {
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          args[raw] = next;
          i += 1;
        } else {
          args[raw] = true;
        }
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  const baseUrl = args.url || process.env.PERGUNTA_URL || 'http://localhost:3000';
  const token = args.token || process.env.PERGUNTA_TOKEN || '';
  const dir = args.dir || './pergunta-forms';
  const slug = typeof args.slug === 'string' ? args.slug : undefined;

  if (command === 'pull') {
    const pulled = await pullForms({ baseUrl, token, outDir: dir, slug });
    for (const item of pulled) {
      console.log(`pulled ${item.slug} -> ${item.dir}`);
    }
    console.log(`Done (${pulled.length} form${pulled.length === 1 ? '' : 's'}).`);
    return;
  }

  if (command === 'push') {
    const results = await pushForms({
      baseUrl,
      token,
      inDir: dir,
      slug,
      publish: Boolean(args.publish),
    });
    for (const r of results) {
      console.log(
        `${r.action} ${r.slug}${r.published ? ' (published)' : ''}`
      );
    }
    console.log(`Done (${results.length} form${results.length === 1 ? '' : 's'}).`);
    return;
  }

  if (command === 'test') {
    const summary = await runLocalFixtureTests({
      inDir: dir,
      slug,
      baseUrl: token ? baseUrl : undefined,
      token: token || undefined,
    });
    for (const r of summary.results) {
      console.log(
        `${r.ok ? 'PASS' : 'FAIL'} [${r.slug}] ${r.fixture}${r.error ? ` — ${r.error}` : ''}`
      );
    }
    console.log(`\n${summary.passed} passed, ${summary.failed} failed.`);
    if (summary.failed > 0) {
      process.exitCode = 1;
    }
    return;
  }

  console.log(`Usage: pergunta <pull|push|test> [options]

Options:
  --url <url>      Pergunta instance URL (or PERGUNTA_URL)
  --token <token>  Personal API token pg_live_... (or PERGUNTA_TOKEN)
  --dir <path>     Local forms directory (default: ./pergunta-forms)
  --slug <slug>    Target a single form slug
  --publish        Promote pushed draft to live production snapshot (push only)`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exitCode = 1;
});
