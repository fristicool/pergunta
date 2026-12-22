# Deploying Pergunta on Coolify + PostgreSQL + Cloudflare R2

Pergunta runs as a standalone Next.js 16 production container (`Dockerfile`) with **zero external SaaS dependencies required**, decoupled PostgreSQL (`pg`), built-in **Better Auth** (email/password + optional OIDC), **QuickJS-NG WebAssembly** server script isolation, AES-256-GCM encrypted secrets, and Cloudflare R2 uploads (with same-origin server fallback).

---

## 1. Create a PostgreSQL Database on Coolify
1. In your Coolify project, click **+ New Resource → Databases → PostgreSQL 16**.
2. Start the database and copy its **Internal Connection URL**.
3. *(Recommended)* Enable Coolify **Scheduled Backups** pointing to your Cloudflare R2 bucket.
4. All tables (`forms`, `submissions`, `script_revisions`, `form_kv`, `webhook_deliveries`, plus Better Auth `user`, `session`, `account`, `verification`) are created and seeded automatically on first boot.

---

## 2. Authentication (Zero External Vendor Required)
By default, Pergunta uses **Better Auth** backed directly by PostgreSQL — users sign up and sign in with email and password immediately on `/dashboard`.

Set a strong session secret:
```env
PERGUNTA_AUTH_SECRET=<openssl rand -hex 32>
APP_BASE_URL=https://forms.your-domain.com
```

### Optional SSO / OIDC (Keycloak, Authentik, Pocket ID, Okta, Auth0)
```env
AUTH_OIDC_NAME=Company SSO
AUTH_OIDC_ISSUER=https://auth.your-domain.com/realms/main
AUTH_OIDC_CLIENT_ID=pergunta
AUTH_OIDC_CLIENT_SECRET=...
# AUTH_DISABLE_PASSWORD=true  # optional: enforce SSO only
```
Legacy Auth0 v4 credentials (`AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, `AUTH0_SECRET`) also remain supported optionally.

---

## 3. Optional: Cloudflare R2 Bucket & CORS Policy
1. Create an R2 bucket (e.g. `pergunta-uploads`) and an **Object Read & Write** API token.
2. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` (plus optional `R2_PUBLIC_BASE_URL` or `R2_ENDPOINT`).
3. Builder image/cover uploads route through same-origin `/api/uploads/direct`. Respondent files try presigned `PUT` first and fall back automatically to `/api/forms/[id]/uploads/direct`, so uploads work even before configuring bucket CORS.
4. For direct browser-to-R2 presigned PUT throughput, add your origin with `PUT` and `Content-Type` allowed under **R2 → Settings → CORS Policy**.

---

## 4. Deploy on Coolify
- **Option A — Dockerfile build pack (recommended with a separate Coolify PostgreSQL database):**
  1. Choose **Dockerfile** build pack and set **Ports Exposes** to `3000`.
  2. Assign your domain (`https://forms.your-domain.com`).
- **Option B — Docker Compose build pack (`docker-compose.yml`):**
  1. Uses internal `expose` (`3000` and `5432`) with no host port bindings.
  2. Assign your domain on the **`app`** service with `:3000` (e.g. `http://forms.your-domain.com:3000` when behind Cloudflare Tunnel, and set `APP_BASE_URL=https://forms.your-domain.com`).

Set Healthcheck path to `/api/health` (HTTP `200`). Expected JSON:
```json
{
  "ok": true,
  "db": "postgres",
  "authMode": "better-auth",
  "betterAuthEnabled": true,
  "multiTenant": false,
  "billingConfigured": false,
  "emailConfigured": false,
  "r2Configured": true,
  "encryptionEnabled": true
}
```

---

## 5. Multi-Tenant EU Cloud Launch Checklist (Optional SaaS Mode)
When running Pergunta as a public multi-tenant SaaS (`pergunta.eu`), enable plan enforcement and Stripe Billing:

```env
PERGUNTA_MULTI_TENANT=true
STRIPE_BILLING_SECRET_KEY=sk_live_...
STRIPE_BILLING_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_PRO_MONTHLY=price_...   # €29/month recurring price in Stripe
STRIPE_PRICE_TEAM_MONTHLY=price_...  # €79/month recurring price in Stripe
STRIPE_BILLING_AUTOMATIC_TAX=true    # recommended for EU VAT collection

OPERATOR_LEGAL_NAME="Your Legal Entity"
OPERATOR_ADDRESS="Full registered EU address"
OPERATOR_VAT_ID="BE0..."
OPERATOR_REGISTRATION="..."
```

1. **Stripe Webhook:** Point a live webhook in Stripe Dashboard to `https://<your-domain>/api/billing/webhook/stripe` listening to:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
   - `invoice.paid`
2. **Stripe Customer Portal:** Enable the Customer Portal in Stripe Dashboard so admins can upgrade, downgrade, update cards, download invoices, and cancel directly from **Dashboard → Billing**.
3. **Self-hosted MIT mode:** Leave `PERGUNTA_MULTI_TENANT=false` (default) to keep every Pro & Team feature and unlimited monthly submissions unlocked with zero billing setup.
