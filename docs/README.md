# PrintMonk documentation

_Scan. Upload. Print._ PrintMonk was previously called QR Print.

PrintMonk is an open-source print counter for print shops, cyber cafés and Common Service Centres. Customers scan a QR code and upload documents from their phone. The shop prints them with one click from its PC, and the files are deleted automatically. There's no WhatsApp number, no pen drive and no commission.

| # | Document | What's in it |
|---|---|---|
| 1 | [The problem and the market](01-problem-and-market.md) | Why WhatsApp-to-print is broken, who it hurts, market size, competitors and pricing, and how PrintMonk is different |
| 2 | [Product guide](02-product-guide.md) | Installing and using PrintMonk Desk, plans, UPI payments, the customer flow, FAQ |
| 3 | [Architecture and security](03-architecture-and-security.md) | System design, the life of a print job, the security model, payments, testing |
| 4 | [Business model and roadmap](04-business-model-and-roadmap.md) | Open core and hosted pricing, no commission, running costs, go-to-market, roadmap, metrics |

**Running and deploying**
- [Deploy with Vercel + Supabase](deploy-vercel.md) (recommended)
- [Deploy with Hostinger + Supabase](deploy-hostinger.md)
- [Local development](../README.md#quick-start-local-development) and [releasing the desktop app](../README.md#releasing-the-desktop-app)

**Product phases**
- [Phase 0 audit and baseline](product/PHASE-0-AUDIT.md) and [implementation plan](product/IMPLEMENTATION-PLAN.md)
- [Phase 1: rebrand to PrintMonk](product/PHASE-1-REBRAND.md)
- [Phase 2: website and customer portal redesign](product/PHASE-2-WEBSITE.md)
- [Phase 3: PrintMonk Desk UX and print reliability](product/PHASE-3-DESKTOP.md)
- [Phase 4: security, billing and operational hardening](product/PHASE-4-SECURITY.md)
- [Operations runbook: backup, restore, monitoring, incidents, retention, secrets](operations/RUNBOOK.md)
- [Phase 5: shop business features (payments, reports, pricing, posters, page ranges)](product/PHASE-5-BUSINESS.md)
- [Specification: multi-branch and Business plan (not approved)](product/SPEC-BUSINESS-PLAN.md)
- [Launch-readiness audit (Phase 6): GO / NO-GO with evidence](product/LAUNCH-READINESS.md)
- [Pilot plan: onboarding 10 to 20 shops, metrics, exit criteria](product/PILOT-PLAN.md)
- [Releasing: versioning, signing, auto-update, rollback](operations/RELEASE.md)
- [Pre-deployment checklist: backup, deploy, verify, restore](operations/PRE-DEPLOY-CHECKLIST.md)

**Background**
- [Review of NearbyPrint](nearbyprint-review.md): the earlier open-source project whose security problems led to this design.

**Live**
- Website and portal: https://qr-print-omega.vercel.app
- Downloads: https://github.com/amanxthink11/qr-print/releases
- Source: https://github.com/amanxthink11/qr-print (MIT)
