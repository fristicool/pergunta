# Deploying Pergunta on Coolify + PostgreSQL + Cloudflare R2

Pergunta runs with zero native SQLite dependencies, a standalone Next.js 16 production container (`Dockerfile`), decoupled PostgreSQL (`pg`), AES-256-GCM encrypted server secrets, and direct-to-R2 presigned uploads.

---

## 1. Create a PostgreSQL Database on Coolify
1. In your Coolify project, click **+ New Resource → Databases → PostgreSQL 16**.
2. Start the database and copy its **Internal Connection URL** (e.g. `postgres://postgres:...@<container>:5432/postgres`).
3. *(Recommended)* Under Coolify's database **Scheduled Backups**, connect your **Cloudflare R2** S3 credentials so Postgres dumps automatically to R2.
4. Tables (`forms`, `submissions`, `script_revisions`, `form_kv`, `webhook_deliveries`) are created and seeded automatically on first boot—no manual migration command required.

---

## 2. Create a Cloudflare R2 Bucket & CORS Policy
1. In Cloudflare Dashboard → **R2 Object Storage**, create a bucket (e.g. `pergunta-uploads`).
2. Create an **R2 API Token** with **Object Read & Write** permissions scoped to that bucket and copy:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME`
3. In the bucket **Settings → CORS Policy**, add your production domain so browser presigned `PUT` uploads succeed:
   ```json
   [
     {
       "AllowedOrigins": ["https://forms.your-domain.com"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["Content-Type"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
4. Respondent `file` uploads and `signature` PNGs remain **private** in R2 (`forms/<formId>/submissions/...`) and are downloaded via authenticated, 5-minute presigned URLs (`/api/forms/[id]/uploads/sign`).
5. Builder cover & image uploads (`forms/<formId>/assets/...`) work either via an optional `R2_PUBLIC_BASE_URL` custom domain or automatically through `/api/uploads/asset`.

---

## 3. Configure Auth0 for Production
In your Auth0 Dashboard → **Applications → Regular Web Application**:
- **Allowed Callback URLs:** `https://forms.your-domain.com/auth/callback`
- **Allowed Logout URLs:** `https://forms.your-domain.com`

---

## 4. Deploy the App Service on Coolify
Coolify supports two build packs for Pergunta:

- **Option A — Dockerfile build pack (recommended with a separate Coolify PostgreSQL database):**
  1. Click **+ New Resource → Application → Git Repository** and choose **Dockerfile** build pack.
  2. Set **Ports Exposes** to `3000` and set your domain (`https://forms.your-domain.com`) with HTTPS enabled.
- **Option B — Docker Compose build pack (`docker-compose.yml`):**
  1. `docker-compose.yml` bundles `app` + `postgres` using internal `expose` (`3000` and `5432`) with no host port bindings so it never conflicts with port `3000` on the host.
  2. In Coolify, assign your domain with port `:3000` on the **`app`** service (`https://forms.your-domain.com:3000`) and set `APP_BASE_URL=https://forms.your-domain.com`.

Configure healthcheck & environment variables in Coolify:
1. Configure **Healthcheck**:
   - Path: `/api/health`
   - Expected HTTP Status: `200`
2. Add **Environment Variables** in Coolify:
   ```env
   DATABASE_URL=postgres://...
   PERGUNTA_ENCRYPTION_KEY=<openssl rand -hex 32>

   APP_BASE_URL=https://forms.your-domain.com
   AUTH0_DOMAIN=your-tenant.us.auth0.com
   AUTH0_CLIENT_ID=...
   AUTH0_CLIENT_SECRET=...
   AUTH0_SECRET=<openssl rand -hex 32>

   R2_ACCOUNT_ID=...
   R2_ACCESS_KEY_ID=...
   R2_SECRET_ACCESS_KEY=...
   R2_BUCKET_NAME=pergunta-uploads
   ```
5. Click **Deploy**. Check `https://forms.your-domain.com/api/health` — you should see:
   ```json
   {
     "ok": true,
     "db": "postgres",
     "auth0Configured": true,
     "r2Configured": true,
     "encryptionEnabled": true
   }
   ```
