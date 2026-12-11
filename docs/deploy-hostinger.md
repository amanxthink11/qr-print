# Deploying with Hostinger + Supabase Cloud, from GitHub

```
git push master ──► GitHub Actions
                     ├─ CI                 tests, typecheck, Rust tests
                     ├─ Deploy portal      builds apps/web ──► branch deploy-web ──► Hostinger Git auto-deploy ──► https://your-domain
                     └─ Deploy Supabase    migrations + Edge Functions + function secrets ──► Supabase Cloud
```

- **Hostinger** serves the customer portal: static files plus `.htaccess`, which handles routing, HTTPS and security headers.
- **Supabase Cloud** (the free plan is enough to start) holds the database, private file storage, shop logins and realtime updates.
- **The desktop app** runs on the shop PC and talks to Supabase directly.

## One-time setup

### 1. Supabase project
1. On [supabase.com](https://supabase.com), create a new project. Choose a strong database password and keep it safe.
2. From **Project Settings → API**, note:
   - the **Project URL** (`https://<ref>.supabase.co`),
   - the **ref**,
   - the **anon / publishable key**.
3. From **Account → Access Tokens**, create a personal access token. It's used only by GitHub Actions.

### 2. GitHub repository settings
In **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Variable | `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| Variable | `VITE_SUPABASE_ANON_KEY` | anon / publishable key |
| Variable | `SUPABASE_PROJECT_REF` | `<ref>` |
| Variable | `HOSTINGER_DEPLOY` | `true` (turns on the portal build for Hostinger) |
| Variable | `PORTAL_ORIGIN` | `https://your-domain` (locks CORS to the portal) |
| Secret | `SUPABASE_ACCESS_TOKEN` | personal access token |
| Secret | `SUPABASE_DB_PASSWORD` | database password |
| Secret | `IP_HASH_SALT` | long random string |
| Secret | `CLEANUP_SECRET` | long random string |

Or use the CLI. Each command prompts for the value, so it never lands in your shell history:
```powershell
gh variable set VITE_SUPABASE_URL
gh secret set SUPABASE_ACCESS_TOKEN
```

Then run both workflows once from the **Actions** tab (**Run workflow**). After that, **Deploy portal** creates the `deploy-web` branch, and **Deploy Supabase** sets up the database and functions.

### 3. Hostinger website
1. In hPanel, create or choose a website on your Cloud plan. A free `*.hostingersite.com` subdomain works.
2. Go to **Websites → Manage → Advanced → Git** and connect your GitHub account. This step is only available in hPanel.
3. Turn on auto-deploy for repository `qr-print`, branch **`deploy-web`**, install path `public_html`.
4. Optionally, connect your own domain and SSL. Afterwards, update the `PORTAL_ORIGIN` variable.

### 4. Cleanup schedule
Edit [`supabase/cron.sql.example`](../supabase/cron.sql.example) with your ref and `CLEANUP_SECRET`, then run it once in the Supabase SQL editor.

### 5. Desktop app
Put the same values in `.env` at the repo root (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_PORTAL_URL=https://your-domain`), then build the installer:
```powershell
npm run build:desktop
```

## Day to day
Push to `master`, and everything that changed is redeployed: the portal to Hostinger, and the schema and functions to Supabase.

## Checks after a deploy
```powershell
curl.exe -s -o NUL -w "%{http_code}" https://your-domain/s/test-shop   # 200 (SPA route)
curl.exe -sI https://your-domain/ | Select-String "content-security-policy"
```
