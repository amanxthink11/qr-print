# Phase 1: rebrand QR Print → PrintMonk

| | |
|---|---|
| **Date** | 12 December 2026 |
| **Base commit** | `08ec252` (Phase 0) |
| **Status** | Implemented and verified locally. **Not deployed, not released.** |
| **Brand** | PrintMonk · *Scan. Upload. Print.* · primary `#2563EB`, dark `#0F172A`, background `#F8FAFC`, success `#10B981` |

> ⚠️ **"PrintMonk" trademark and domain availability are unverified.** No domain was added and the portal still runs on `qr-print-omega.vercel.app`. The legal entity name on the Terms and Privacy pages is set to "PrintMonk" and **must match the name used for payment-provider KYC** before you take payments.

## What changed

### Central brand configuration
- **`shared/brand.ts`** (new) holds two kinds of values, imported by both apps as `@brand`:
  - **`brand`** can change: name, desk app name, tagline (EN and HI), former name, palette, support email.
  - **`stable`** must **never** change:
    - the app identifier `org.qrprint.desk`;
    - the portal origin;
    - the `/s/` and `/j/` route builders;
    - saved-settings keys (`qrprint.*`);
    - the repository URL;
    - the download asset names.
- **Aliases:** `@brand` added to both Vite configs and tsconfigs, plus a root `vitest.config.ts` with the same aliases.

### Customer portal and website (`apps/web`)
- **`src/lib/routes.ts`** (new): route parsing moved out of `App.tsx` so it can be tested.
  - **Behaviour unchanged:** `/s/:shopId` and `/j/:jobId#token` work as before.
  - **One hardening fix:** a malformed `#token` no longer crashes the app. Previously `decodeURIComponent` could throw on page load.
- **`src/components/Logo.tsx`** (new) and **`public/favicon.svg`**: the PrintMonk mark.
- **`src/App.tsx`**: logo and brand name in the header.
- **`src/lib/i18n.ts`**: `appName` and `tagline` come from the brand config in both **English and Hindi** (स्कैन करें। अपलोड करें। प्रिंट करें।). The language key is unchanged.
- **`src/lib/storage.ts`**: keys and the job-link format come from `stable`, with **the same values** as before.
- **`src/site.ts`**: built from the brand config; download link unchanged (legacy asset name).
- **Copy changes:**
  - `src/pages/Landing.tsx`: tagline eyebrow, "Install PrintMonk Desk", and a new FAQ "Is PrintMonk the same as QR Print?".
  - `src/pages/Legal.tsx`: "previously called QR Print" notice; desk app name.
  - `src/components/Footer.tsx`: "© PrintMonk (formerly QR Print)".
- **`src/styles.css`**: new palette. Primary buttons are blue with a hover state. Success fills use `#10B981`; success **text** uses `#047857`, because `#10B981` on white fails WCAG AA for text.
- **`index.html`**: title, theme colour and description.

### Desktop app (`apps/desktop`)
- **`src/components/Logo.tsx`** (new).
- **`src/components/Login.tsx`**: logo, "PrintMonk Desk", the tagline, and "formerly QR Print Desk".
- **`src/components/Dashboard.tsx`**: a brand line in the header.
- **`src/components/SettingsPanel.tsx`**: UPI help text names PrintMonk.
- **`src/lib/settings.ts`**: settings key comes from `stable` (**unchanged** `qrprint.desk.settings`).
- **`src/lib/poster.ts`**: rebranded A4 poster (blue band, framed QR, "PrintMonk | Scan. Upload. Print." footer, PDF title). **The QR still encodes exactly the same shop URL.** `posterCopy()` was split out so it can be tested.
- **`src/styles.css`**, **`index.html`**: palette and title.
- **`src-tauri/tauri.conf.json`**:
  - `productName` and window title → **PrintMonk Desk**;
  - publisher → PrintMonk contributors;
  - description and copyright updated;
  - **`identifier` unchanged (`org.qrprint.desk`)**;
  - new `installerHooks`.
- **`src-tauri/windows/hooks.nsh`** (new): the **upgrade migration**. Before installing, it silently removes an existing "QR Print Desk" install and its leftover registry key, **without** `/DELETEAPPDATA`, so the sign-in and settings in `%LOCALAPPDATA%\org.qrprint.desk` are kept.
- **`src-tauri/src/printing.rs`**:
  - spool job title is now "PrintMonk job";
  - the new `PRINTMONK_SUMATRA` variable is read, and **`QRPRINT_SUMATRA` still works**;
  - the internal temp folder name `qrprint-desk` is unchanged.
- **`src-tauri/src/lib.rs`**, **`Cargo.toml`**: strings.
- **`app-icon.svg`** and **`src-tauri/icons/*`**: regenerated from the new mark.

### Docs, notices, scripts
- **Docs:**
  - `README.md`: rename note, a new **Brand** section, and release instructions (attach `PrintMonk-Desk-setup.exe` **and** the legacy `QR-Print-Desk-setup.exe`).
  - `docs/README.md` and `docs/01` to `04`: product name updated. Repository URLs are unchanged.
- **`LICENSE`**: "PrintMonk contributors" added; the **original "QR Print contributors" notice is kept** (MIT).
- **`resources/sumatra/LICENSE-SumatraPDF.txt`**, `scripts/*.ps1`: product name.
- **Left unchanged on purpose** (historical records): `docs/product/PHASE-0-AUDIT.md`, `IMPLEMENTATION-PLAN.md`, `docs/nearbyprint-review.md`.

### Tests
- **`tests/rebrand.test.ts`** (new, 15 tests) covers:
  - brand values and installer display names;
  - the **unchanged** identifier, storage keys, portal origin, opener allow-list and legacy download link;
  - the upgrade hook: it removes the old install by its exact registry keys, and its single `ExecWait` never passes `DELETEAPPDATA`;
  - `/s/` and `/j/` routes, including tokens, upper-case UUIDs, percent-encoding, malformed fragments and a round trip;
  - Hindi and English key parity, with no "QR Print" left in either;
  - the poster URL unchanged, and the poster PDF builds.

**Not changed:** database schema, migrations, Edge Functions, RLS, shop IDs, storage paths, authentication, subscription records, routes, CORS and the desktop opener allow-list. The **MIT licence** stays.

## Verification (run 12 Dec 2026)

| Check | Result |
|---|---|
| `npx vitest run` | ✅ **37 / 37** (22 existing + 15 new) |
| `cargo test` | ✅ 10 / 10 |
| `cargo clippy --all-targets` | ✅ 0 warnings |
| `tsc --noEmit` (portal, desktop) | ✅ both pass |
| `vite build` (portal, desktop) | ✅ both pass |
| NSIS installer build (`npm run build:desktop`) | ✅ `PrintMonk Desk_0.2.0_x64-setup.exe` (16.6 MB), hook included, `BUNDLEID org.qrprint.desk` |
| **Upgrade test:** released v0.2.0 "QR Print Desk" → PrintMonk installer (silent, this PC) | ✅ Old uninstall entry, publisher key, install folder and Start-menu shortcut all removed; one "PrintMonk Desk" entry; SumatraPDF present; **app data identical before and after** (432 files) |
| Upgraded app launch | ✅ Opens as "PrintMonk Desk" with the new branding and uses the same `org.qrprint.desk` WebView profile |
| Uninstalling PrintMonk keeps app data | ✅ |
| Portal production build in a browser | ✅ Landing page rebranded; the **existing `/s/aman-singh` link** loads the real shop (read-only call to the live backend) |

**Test install removed afterwards:** nothing is left installed, and the app data folder is kept.

**Caveat:** the installer test ran inside the Claude desktop app's sandboxed view of `%LOCALAPPDATA%`. It is internally consistent (both versions saw the same view), but it should be repeated on a real Windows profile or a clean VM.

## Compatibility checks

| Item (PHASE-0-AUDIT §6) | Status |
|---|---|
| R-1 `/s/:shopId` and the poster domain | ✅ Unchanged, tested; the poster QR encodes the same URL |
| R-2 `/j/:jobId#token` | ✅ Unchanged, tested; malformed tokens no longer crash |
| R-3 Tauri identifier | ✅ `org.qrprint.desk` unchanged; tested against `tauri.conf.json` |
| R-4 productName and install identity | ✅ Changed, **with a verified migration** (installer hook + upgrade test) |
| R-5 saved-settings keys | ✅ Unchanged values, tested |
| R-6 opener allow-list | ✅ Unchanged (old portal and repository still allowed), tested |
| R-7 download links | ✅ Website still uses the legacy asset name. Releases must attach both names (README) |
| R-8 CORS `PORTAL_ORIGIN` | ✅ No change needed (domain unchanged) |
| R-9 Auth redirect URLs | ⚪ Not touched (no new domain) |
| R-10 GitHub repository name | ✅ Not renamed |
| R-11 Razorpay plan names | ⚪ No account yet; rename in the dashboard when created |
| R-12 temp folder and environment variable | ✅ Old folder kept; old variable still honoured |
| R-13 legal name | ⚠️ Set to "PrintMonk"; must match KYC |
| Database and subscriptions | ✅ No migration; no brand strings in the schema |

## Remaining risks and open items
1. **The production site still shows QR Print** until this is committed and pushed (Vercel deploys on push). This phase deploys nothing.
2. **A shop that is signed in to v0.2.0 hasn't been tested end to end.** On this PC the existing login was made in the developer build, which uses a different web origin. The identifier, the origin (`http://tauri.localhost`) and the data folder are identical, so the session should carry over. Confirm manually: sign in to v0.2.0, run the PrintMonk installer, reopen.
3. **No auto-updater yet** (audit H-6). Shops on v0.1 or v0.2 see the new name only after installing the new release by hand. The plan recommended shipping the updater **before** the rebrand; this phase reversed that order at your request.
4. **The new poster hasn't been printed on paper.** It's checked as a PDF only.
5. **Trademark and domain for "PrintMonk" are unverified.** If a domain is added later, follow the Phase 3 steps in the implementation plan (CORS for both domains, keep the old domain, allow-list update first).
6. **Not rebranded yet (external systems):** Supabase Auth email templates (default text), the Supabase and Vercel project names (internal), and the GitHub repository name (kept on purpose).
7. **The landing page is English only** (as before). The customer portal is bilingual.
8. **Open Phase 0 findings** (H-1 to H-6 and others) are untouched by this phase.

## Completion
**About 90% of the Phase 1 scope.**
- **Done (code):** website, portal, desktop UI, installer names with a verified upgrade path, posters, docs, user-facing strings, English and Hindi, the central brand config, tests.
- **Left to verify:** item 2 (signed-in upgrade on a real profile) and item 4 (printed poster).
- **Left to do:** deploy and release, which need your approval.
