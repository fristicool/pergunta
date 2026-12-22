# Pergunta

**The programmable form platform for teams** — combining a clean `/slash` block editor with reactive `client.js` hooks, **QuickJS-NG WebAssembly** isolated server scripts, persistent per-form KV state, Mollie & Stripe checkout blocks, EU VIES VAT validation & PDF invoices, transactional emails, team RBAC, HMAC-SHA256 webhooks, and zero-SaaS MIT self-hosting.

- Website: https://pergunta.eu
- Docs: https://pergunta.eu/docs
- Pricing: https://pergunta.eu/pricing
- License: [MIT License](./LICENSE) (100% full-featured self-hosting, zero license keys)

## Highlights

- **28 block types** on a clean `/slash` canvas (`payment`, `repeater`, `computed`, `combobox`, `section`, `page_break`, `radio`, `multiselect`, `slider`, `scale`, `file`, `signature`, `markdown`, `callout`, `hidden`, and more).
- **Real server isolation (QuickJS WASM):** Every `onBeforeLoad`, Named Server Action, and `onSubmit` runs inside a fresh QuickJS-NG WebAssembly runtime (`32 MB` memory limit, `512 KB` stack limit, CPU interrupt timeout for both sync and async loops, pure JSON string bridges — zero host V8 object exposure).
- **Hardened SSRF protection:** `ctx.fetch()` and `ctx.webhook()` enforce per-form domain allowlists, DNS resolution checks blocking private/loopback/IPv4-mapped-IPv6/metadata IPs, and per-hop `redirect: 'manual'` validation (max 3 hops).
- **Zero-SaaS authentication:** Built-in email/password auth via Better Auth stored directly in PostgreSQL (or PGlite locally). Optional generic OIDC (`Keycloak`, `Authentik`, `Pocket ID`), Google, GitHub, or legacy Auth0.
- **EU-ready infrastructure:** Decoupled PostgreSQL (`pg`), AES-256-GCM secret encryption (`PERGUNTA_ENCRYPTION_KEY`), and Cloudflare R2 file storage with same-origin fallback.

## Quickstart (Local — Zero External Keys)

```bash
npm install
npm run dev
```

Open http://localhost:3000 (or http://localhost:3000/dashboard to sign up with email/password). When `DATABASE_URL` is unset, Pergunta stores data automatically in embedded WASM PostgreSQL (PGlite) at `./data/pglite`.

## Self-Hosting with Docker Compose

```bash
cp .env.example .env
# Generate random secrets:
# openssl rand -hex 32
docker compose up -d --build
```

Tables (11 app tables: `forms`, `submissions`, `script_revisions`, `form_kv`, `webhook_deliveries`, `email_deliveries`, `workspaces`, `workspace_members`, `api_tokens`, `form_analytics_events`, `partial_submissions`, plus 4 Better Auth tables: `user`, `session`, `account`, `verification`) are initialized automatically on first boot. Verify health at `GET /api/health`.

See [DEPLOY.md](./DEPLOY.md) for Coolify + decoupled PostgreSQL + Cloudflare R2 + Cloudflare Tunnel instructions.

## Testing & Verification

```bash
npm run typecheck
npm test
PERGUNTA_PGLITE_DIR=:memory: npm run build
```

## License

Pergunta is licensed under the [MIT License](./LICENSE).
