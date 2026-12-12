# Releasing PrintMonk (desktop, portal, backend)

Nothing here runs automatically except where it says so. Every production step needs explicit approval.

## 0. What a push does (updated 12 December 2026)

| Trigger | What happens |
|---|---|
| Push to `master` | `ci.yml` runs tests (no deploy). |
| Push to `master` | Vercel rebuilds and publishes the portal (`apps/web`), unless the Vercel Production Branch is changed to `production` (recommended). |
| Push | **Nothing happens to the database or Edge Functions.** `deploy-supabase.yml` is now manual only: Actions → Deploy Supabase (manual), scope `plan-only` / `migrations-and-functions` / `functions-only`, confirm text `deploy production`, GitHub environment `production`. |

Correction: earlier versions of this document said a push deployed the database. The old workflow did run on push, but the repository never had the `SUPABASE_ACCESS_TOKEN` secret, so it skipped itself. It also deployed only 3 of the 6 functions. Both problems are fixed by the manual workflow.

To use the manual workflow, the owner needs to:
- create the GitHub environment `production`, with required reviewers;
- add the secret `SUPABASE_ACCESS_TOKEN` to that environment.

Or deploy from a local terminal with the Supabase CLI. Always take the pre-deploy backup first: `docs/operations/PRE-DEPLOY-CHECKLIST.md`.

**Safe order:** database migration, then functions, then portal, then desktop release.
- The portal and desktop tolerate a database that is not migrated yet (`apps/web/src/lib/payment.ts`, `PaymentBar`), so the Vercel/Supabase race on push is harmless.
- The reverse order (new database with old clients) is also tested: see `tests/db-upgrade.test.ts`.

## 1. Versioning

- One version for the whole product, in `package.json`, `apps/*/package.json`, `apps/desktop/src-tauri/tauri.conf.json` and `Cargo.toml`.
- Releases: `v0.1.0` and `v0.2.0` are published. **`0.3.0` is the next release candidate (not published).**
- The Tauri identifier stays `org.qrprint.desk` forever. Changing it would lose every shop's sign-in and settings. A test enforces this.
- Release assets:
  - `PrintMonk.Desk_<version>_x64-setup.exe`;
  - **the fixed name `QR-Print-Desk-setup.exe`**, which the website's Download button links to (`/releases/latest/download/QR-Print-Desk-setup.exe`).

  Keep uploading the fixed name, or change the website link in the same release.

## 2. Build

```powershell
.\scripts\prepare-sumatra.ps1
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'
npm run build:desktop
```

The first command copies SumatraPDF 3.6.1. It stops if the version differs from the licence notice, and it prints the SHA-256.

The installer is written to `apps/desktop/src-tauri/target/release/bundle/nsis/`.

## 3. Code signing (missing: needs a certificate)

The installer is **unsigned** today. Windows SmartScreen shows "Windows protected your PC", and some antivirus tools flag unsigned installers. What's needed, one of:

| Option | Notes |
|---|---|
| Azure Trusted Signing | Low cost. Needs an identity-validated organisation or individual, and is limited by country. Check whether India is eligible. |
| OV code-signing certificate (Sectigo, DigiCert, SSL.com …) | Hardware token or cloud HSM. Reputation with SmartScreen builds over time. |
| EV code-signing certificate | Immediate SmartScreen reputation. Most expensive. |

Once you have one, sign with Tauri's custom sign command (`tauri.conf.json`). Example for a cloud-HSM `signtool` setup:

```json
"bundle": { "windows": { "signCommand": "signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /sha1 <CERT_THUMBPRINT> %1" } }
```

Never commit certificates, PFX files or passwords.

## 4. Auto-update (not configured: needs a key pair)

Tauri's updater checks a `latest.json` and installs signed updates. The steps, each needing your action:

1. Generate an updater key pair **on your own machine** with `npx tauri signer generate -w %USERPROFILE%\.tauri\printmonk.key`. Keep the private key and its password secret and backed up: if lost, existing installs can never update again.
2. Add `tauri-plugin-updater` (Rust and JS), plus this config:
   ```json
   "bundle": { "createUpdaterArtifacts": true },
   "plugins": { "updater": {
     "pubkey": "<contents of printmonk.key.pub>",
     "endpoints": ["https://github.com/amanxthink11/qr-print/releases/latest/download/latest.json"]
   } }
   ```
3. Build with `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` set in the environment. Upload the `.exe`, its `.sig` and `latest.json` to the release.
4. In the app: check for updates on start, and offer "Restart to update" only when no job is printing.

Until this ships, shops update by downloading the new installer. The NSIS installer upgrades in place, keeping sign-in and settings.

## 5. Release checklist

1. All checks pass: `npx vitest run`, `npx tsc -p apps/web`, `npx tsc -p apps/desktop`, `cargo test`, `cargo clippy --all-targets -- -D warnings`, `deno check` (functions), and both builds.
2. The hardware matrix (`docs/product/PHASE-3-DESKTOP.md` §5) has been run on the release candidate. Record which items were run on which machine and Windows version.
3. Approved: push (this deploys the database, functions and portal). Then check `select public.ops_health();` and the function logs.
4. Smoke test on production with the pilot shop: upload, print, confirm, reject, and the status page.
5. Approved: publish the GitHub release with the installer, the fixed-name copy, the SHA-256 and SumatraPDF's version and hash.

## 6. Rollback

| Part | How |
|---|---|
| Desktop | Re-publish `v0.2.0` as the latest release (and its fixed-name asset). Shops reinstall it over 0.3.0. Settings are kept, and the 0.3.0 print journal is ignored. |
| Portal | Vercel → Deployments → promote the previous deployment. |
| Functions | `git checkout <previous tag> -- supabase/functions` then `supabase functions deploy …`. |
| Database | `supabase/rollback/20261214000000_down.sql`, then `…20261213000000_down.sql`, in that order, after rolling back the functions. Each script lists its data impact and is tested. |
