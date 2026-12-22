import fs from 'node:fs';
import path from 'node:path';

function normalizeBaseUrl(raw) {
  const url = String(raw || '').trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('Pergunta base URL is required (--url or PERGUNTA_URL)');
  }
  return url;
}

function buildHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token && String(token).trim()) {
    headers.Authorization = `Bearer ${String(token).trim()}`;
  }
  return headers;
}

export async function pullForms({
  baseUrl,
  token,
  outDir = './pergunta-forms',
  slug,
  fetchImpl = globalThis.fetch,
}) {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetchImpl(`${base}/api/forms`, {
    headers: buildHeaders(token),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch forms (HTTP ${res.status})`);
  }
  const data = await res.json();
  const forms = Array.isArray(data?.forms) ? data.forms : [];
  const filtered = slug ? forms.filter((f) => f.slug === slug) : forms;

  fs.mkdirSync(outDir, { recursive: true });
  const pulled = [];

  for (const form of filtered) {
    const dir = path.join(outDir, form.slug);
    fs.mkdirSync(dir, { recursive: true });

    const manifest = {
      title: form.title,
      slug: form.slug,
      description: form.description ?? '',
      blocks: form.blocks ?? [],
      theme: form.theme ?? {},
      scriptConfig: {
        allowedDomains: form.scriptConfig?.allowedDomains ?? [],
      },
      emailConfig: form.emailConfig ?? {},
      ...(form.workspaceId ? { workspaceId: form.workspaceId } : {}),
    };

    fs.writeFileSync(
      path.join(dir, 'form.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'client.js'),
      String(form.clientScript ?? ''),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'server.js'),
      String(form.serverScript ?? ''),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'fixtures.json'),
      JSON.stringify(form.fixtures ?? [], null, 2) + '\n',
      'utf8'
    );
    pulled.push({ slug: form.slug, dir });
  }

  return pulled;
}

export function readLocalFormDirs(inDir, slug) {
  if (!fs.existsSync(inDir)) return [];
  const entries = fs.readdirSync(inDir, { withFileTypes: true });
  const dirs = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (slug && entry.name !== slug) continue;
    const dir = path.join(inDir, entry.name);
    const formJsonPath = path.join(dir, 'form.json');
    if (!fs.existsSync(formJsonPath)) continue;

    const manifest = JSON.parse(fs.readFileSync(formJsonPath, 'utf8'));
    if (!manifest.title || !manifest.slug || !Array.isArray(manifest.blocks)) {
      throw new Error(
        `Invalid form.json in ${dir}: requires title, slug, and blocks[]`
      );
    }

    const clientPath = path.join(dir, 'client.js');
    const serverPath = path.join(dir, 'server.js');
    const fixturesPath = path.join(dir, 'fixtures.json');

    dirs.push({
      dir,
      manifest,
      clientScript: fs.existsSync(clientPath)
        ? fs.readFileSync(clientPath, 'utf8')
        : '',
      serverScript: fs.existsSync(serverPath)
        ? fs.readFileSync(serverPath, 'utf8')
        : '',
      fixtures: fs.existsSync(fixturesPath)
        ? JSON.parse(fs.readFileSync(fixturesPath, 'utf8'))
        : [],
    });
  }

  return dirs;
}

export async function pushForms({
  baseUrl,
  token,
  inDir = './pergunta-forms',
  slug,
  publish = false,
  fetchImpl = globalThis.fetch,
}) {
  const base = normalizeBaseUrl(baseUrl);
  const localForms = readLocalFormDirs(inDir, slug);

  const listRes = await fetchImpl(`${base}/api/forms`, {
    headers: buildHeaders(token),
  });
  if (!listRes.ok) {
    throw new Error(`Failed to list remote forms (HTTP ${listRes.status})`);
  }
  const listData = await listRes.json();
  const bySlug = new Map(
    (Array.isArray(listData?.forms) ? listData.forms : []).map((f) => [
      f.slug,
      f,
    ])
  );

  const results = [];

  for (const item of localForms) {
    const existing = bySlug.get(item.manifest.slug);
    const payload = {
      title: item.manifest.title,
      slug: item.manifest.slug,
      description: item.manifest.description ?? '',
      blocks: item.manifest.blocks,
      theme: item.manifest.theme ?? {},
      clientScript: item.clientScript,
      serverScript: item.serverScript,
      fixtures: item.fixtures,
      ...(item.manifest.emailConfig ? { emailConfig: item.manifest.emailConfig } : {}),
    };

    let formId = existing?.id;
    let action = 'updated';

    if (existing) {
      const patchBody = {
        ...payload,
        ...(item.manifest.scriptConfig
          ? {
              scriptConfig: {
                allowedDomains:
                  item.manifest.scriptConfig.allowedDomains ?? [],
              },
            }
          : {}),
      };
      const res = await fetchImpl(`${base}/api/forms/${existing.id}`, {
        method: 'PATCH',
        headers: buildHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(patchBody),
      });
      if (!res.ok) {
        throw new Error(
          `Failed to update "${item.manifest.slug}" (HTTP ${res.status})`
        );
      }
      const data = await res.json();
      formId = data?.form?.id ?? existing.id;
    } else {
      action = 'created';
      const res = await fetchImpl(`${base}/api/forms`, {
        method: 'POST',
        headers: buildHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...payload,
          ...(item.manifest.workspaceId
            ? { workspaceId: item.manifest.workspaceId }
            : {}),
          ...(item.manifest.scriptConfig
            ? {
                scriptConfig: {
                  allowedDomains:
                    item.manifest.scriptConfig.allowedDomains ?? [],
                  secrets: {},
                },
              }
            : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(
          `Failed to create "${item.manifest.slug}" (HTTP ${res.status})`
        );
      }
      const data = await res.json();
      formId = data?.form?.id;
    }

    let published = false;
    if (publish && formId) {
      const pubRes = await fetchImpl(`${base}/api/forms/${formId}/publish`, {
        method: 'POST',
        headers: buildHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'publish' }),
      });
      if (!pubRes.ok) {
        throw new Error(
          `Failed to publish "${item.manifest.slug}" (HTTP ${pubRes.status})`
        );
      }
      published = true;
    }

    results.push({ slug: item.manifest.slug, id: formId, action, published });
  }

  return results;
}

export async function runLocalFixtureTests({
  inDir = './pergunta-forms',
  slug,
  baseUrl,
  token,
  fetchImpl = globalThis.fetch,
}) {
  if (!fs.existsSync(inDir)) {
    throw new Error(`Forms directory not found: ${inDir}`);
  }
  const localForms = readLocalFormDirs(inDir, slug);
  const results = [];
  let passed = 0;
  let failed = 0;

  let remoteBySlug = new Map();
  const useRemote = Boolean(baseUrl && token);
  if (useRemote) {
    const base = normalizeBaseUrl(baseUrl);
    const listRes = await fetchImpl(`${base}/api/forms`, {
      headers: buildHeaders(token),
    });
    if (!listRes.ok) {
      throw new Error(
        `Remote authentication or form list failed (HTTP ${listRes.status})`
      );
    }
    const data = await listRes.json();
    remoteBySlug = new Map(
      (Array.isArray(data?.forms) ? data.forms : []).map((f) => [f.slug, f])
    );
  }

  for (const item of localForms) {
    // Structural schema checks always run
    if (!item.manifest.slug || !Array.isArray(item.manifest.blocks)) {
      failed += 1;
      results.push({
        slug: item.manifest.slug,
        fixture: 'schema',
        ok: false,
        error: 'Invalid form.json schema',
      });
      continue;
    }

    // Always syntax-check client.js and server.js even when a form has 0 fixtures
    const syntaxErrors = [];
    try {
      if (item.clientScript.trim()) new Function(item.clientScript);
    } catch (err) {
      syntaxErrors.push(`client.js syntax: ${err.message}`);
    }
    try {
      if (item.serverScript.trim()) new Function(item.serverScript);
    } catch (err) {
      syntaxErrors.push(`server.js syntax: ${err.message}`);
    }
    if (syntaxErrors.length > 0) {
      failed += 1;
      results.push({
        slug: item.manifest.slug,
        fixture: 'syntax',
        ok: false,
        error: syntaxErrors.join('; '),
      });
      continue;
    }

    const remoteForm = remoteBySlug.get(item.manifest.slug);
    if (useRemote && !remoteForm?.id) {
      failed += 1;
      results.push({
        slug: item.manifest.slug,
        fixture: 'remote',
        ok: false,
        error: `Remote form "${item.manifest.slug}" not found. Push it first before running remote tests.`,
      });
      continue;
    }

    for (const fixture of item.fixtures ?? []) {
      const fixtureName = fixture.name || fixture.id || 'unnamed';
      if (useRemote && remoteForm?.id) {
        const base = normalizeBaseUrl(baseUrl);
        const res = await fetchImpl(`${base}/api/forms/${remoteForm.id}/dry-run`, {
          method: 'POST',
          headers: buildHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            values: fixture.values ?? {},
            serverScript: item.serverScript,
            ...(item.manifest.scriptConfig
              ? {
                  scriptConfig: {
                    allowedDomains:
                      item.manifest.scriptConfig.allowedDomains ?? [],
                  },
                }
              : {}),
          }),
        });
        if (!res.ok) {
          failed += 1;
          results.push({
            slug: item.manifest.slug,
            fixture: fixtureName,
            ok: false,
            error: `Dry-run HTTP ${res.status}`,
          });
          continue;
        }
        const data = await res.json();
        const serverOut = data?.serverResult?.output ?? {};
        const errors = [];
        if (fixture.expectOutputKeys && Array.isArray(fixture.expectOutputKeys)) {
          for (const key of fixture.expectOutputKeys) {
            if (!(key in serverOut)) {
              errors.push(`Missing output key "${key}"`);
            }
          }
        }
        if (data?.serverResult?.ok === false && !fixture.expectBlocked) {
          errors.push(data.serverResult.error || 'Server script failed');
        }
        if (errors.length === 0) {
          passed += 1;
          results.push({ slug: item.manifest.slug, fixture: fixtureName, ok: true });
        } else {
          failed += 1;
          results.push({
            slug: item.manifest.slug,
            fixture: fixtureName,
            ok: false,
            error: errors.join('; '),
          });
        }
      } else {
        // Offline static fixture validation (CI without live server)
        const hasValues =
          fixture.values && typeof fixture.values === 'object' && !Array.isArray(fixture.values);
        const syntaxErrors = [];
        try {
          if (item.clientScript.trim()) new Function(item.clientScript);
        } catch (err) {
          syntaxErrors.push(`client.js syntax: ${err.message}`);
        }
        try {
          if (item.serverScript.trim()) new Function(item.serverScript);
        } catch (err) {
          syntaxErrors.push(`server.js syntax: ${err.message}`);
        }
        if (hasValues && syntaxErrors.length === 0) {
          passed += 1;
          results.push({
            slug: item.manifest.slug,
            fixture: fixtureName,
            ok: true,
            mode: 'offline',
          });
        } else {
          failed += 1;
          results.push({
            slug: item.manifest.slug,
            fixture: fixtureName,
            ok: false,
            error: hasValues ? syntaxErrors.join('; ') : 'Fixture missing values object',
          });
        }
      }
    }
  }

  return { passed, failed, results };
}
