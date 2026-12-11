# Deploying with Vercel + Supabase Cloud

```
git push master ──► Vercel (GitHub integration)   builds apps/web ──► https://<project>.vercel.app
               └──► GitHub Actions "Deploy Supabase"   migrations + Edge Functions ──► Supabase Cloud
```

Vercel builds and hosts the customer portal. Every push to `master` goes live, and every pull request gets its own preview URL. Supabase holds the database, private file storage, shop logins and realtime updates. Both free plans are enough to start.

## One-time setup

### 1. Supabase project
1. On [supabase.com](https://supabase.com), click **New project**. Pick the region closest to your shops (Mumbai for India), and generate and save a **database password**.
2. Keep **Project Settings → API** open: it shows the **Project URL** and the **anon / publishable key**.
3. Create a token at **Account → Access Tokens** (it starts with `sbp_`).

### 2. GitHub settings and the backend deploy
From the repo root, run:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-github.ps1
```
For the portal address, enter `https://<your-vercel-project>.vercel.app`. You can change it later with `gh variable set PORTAL_ORIGIN`.

The script stores the Supabase settings and generated secrets in GitHub, starts the Supabase deploy, writes `.env` and `supabase\cron.local.sql`, and prints the two values Vercel needs.

### 3. Vercel project
1. On [vercel.com](https://vercel.com), sign in with GitHub and choose **Add New → Project → Import** `qr-print`.
2. Set **Root Directory** to **`apps/web`**. Everything else comes from [`apps/web/vercel.json`](../apps/web/vercel.json).
3. Under **Environment Variables**, add:
   - `VITE_SUPABASE_URL`: `https://<ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY`: the anon / publishable key
4. Click **Deploy**.

If the final `*.vercel.app` address is different from what you gave the script, update it:
```powershell
gh variable set PORTAL_ORIGIN --body https://<final>.vercel.app
gh workflow run deploy-supabase.yml
```

### 4. Cleanup schedule
After the first Supabase deploy succeeds, paste `supabase\cron.local.sql` into **Supabase → SQL Editor** and click **Run**.

### 5. Desktop app
`.env` already points at your project and portal. Build the installer with:
```powershell
npm run build:desktop
```

## Custom domain
Add the domain in **Vercel → Project → Settings → Domains**, then update `PORTAL_ORIGIN`, `VITE_PORTAL_URL` in `.env`, and rebuild the desktop app so the QR codes use the new address.

## Checks after a deploy
```powershell
curl.exe -s -o NUL -w "%{http_code}" https://<project>.vercel.app/s/test-shop   # 200 (SPA route)
curl.exe -sI https://<project>.vercel.app/ | Select-String "content-security-policy"
```
