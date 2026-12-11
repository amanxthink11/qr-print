# Deploying with Vercel + Supabase Cloud

```
git push master ──► Vercel (GitHub integration)   builds apps/web ──► https://<project>.vercel.app
               └──► GitHub Actions "Deploy Supabase" (optional)   migrations + Edge Functions ──► Supabase Cloud
```

Vercel builds and hosts the customer portal. Every push to `master` goes live, and every pull request gets its own preview URL. Supabase holds the database, private file storage, shop logins and realtime updates. Both free plans are enough to start.

## One-time setup

### 1. Supabase project
On [supabase.com](https://supabase.com), click **New project** and pick the region closest to your shops (Mumbai for India). Leave **Project Settings → API Keys** open: it shows the **publishable key**.

### 2. Backend: database, functions, cleanup
Log in once, then run the setup script from the repo root. `login` opens the browser; approve, then type the code it shows.
```powershell
npx supabase login
powershell -ExecutionPolicy Bypass -File .\scripts\setup-supabase.ps1 -ProjectRef <ref> -PortalOrigin https://<project>.vercel.app
```
The script:
- links the project and applies the migrations,
- generates and sets the function secrets,
- deploys `create-job`, `submit-job` and `cleanup`,
- schedules the cleanup job.

No database password or access token is needed.

### 3. Vercel project
1. On [vercel.com](https://vercel.com), sign in with GitHub and choose **Add New → Project → Import** `qr-print`, then **Import single project** for `apps/web`.
2. **Root Directory** must be **`apps/web`**. Everything else comes from [`apps/web/vercel.json`](../apps/web/vercel.json).
3. Under **Environment Variables**, add:
   - `VITE_SUPABASE_URL`: `https://<ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY`: the publishable key (`sb_publishable_...`)
4. Click **Deploy**.

If the final address differs from the `-PortalOrigin` you used, set it again:
```powershell
npx supabase secrets set --remote --yes PORTAL_ORIGIN=https://<final-address>
```

### 4. Desktop app
Create `.env` at the repo root with the same `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, plus `VITE_PORTAL_URL=https://<project>.vercel.app`. Then build the installer:
```powershell
npm run build:desktop
```

### 5. Optional: deploy the backend from GitHub on every push
The **Deploy Supabase** workflow applies new migrations and redeploys the functions whenever `supabase/` changes. To turn it on, add:
- the repository variable `SUPABASE_PROJECT_REF` = `<ref>`
- the repository secret `SUPABASE_ACCESS_TOKEN`. Create the token under **Account → Access Tokens**, scoped to the project, with **Full access** and a long expiry.

## Custom domain
Add the domain in **Vercel → Project → Settings → Domains**. If its DNS is on Cloudflare, set the record to **DNS only** (grey cloud). Then update `PORTAL_ORIGIN` (step 3), update `VITE_PORTAL_URL` in `.env`, and rebuild the desktop app so the QR codes use the new address.

## Checks after a deploy
```powershell
curl.exe -s -o NUL -w "%{http_code}" https://<project>.vercel.app/s/test-shop   # 200 (SPA route)
curl.exe -sI https://<project>.vercel.app/ | Select-String "content-security-policy"
```
