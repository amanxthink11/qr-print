# Specification: multi-branch management and Business plan (NOT APPROVED)

Status: **proposal only.** Both feature flags are off in `shared/features.ts` (`multiBranch: false`, `businessPlan: false`), and no Business price appears in the product, database or billing code (`tests/business.test.ts` enforces this). There is **no Starter plan**, and none will be added without a separate decision.

Live plans, unchanged:

| Plan | Jobs per month | Price |
|---|---|---|
| Free | 100 | ₹0 |
| Pro | 10,000 (fair use) | ₹199 / month or ₹1,499 / year |

## Proposed Business plan

| Item | Proposal |
|---|---|
| Price | ₹499 / month (yearly price to be decided) |
| Branches | Up to 3 counters, each with its own QR code, queue and printers |
| Jobs | 10,000 per branch per month (fair use) |
| Extras | Combined reports across branches, staff logins per branch |

## What turning it on would need

1. **Data model.** An `organizations` table (owner, plan), `shops.organization_id`, and staff membership with roles. Today `shops.owner_id` is unique: one shop per account. Every policy that keys on `owner_id` would move to membership checks, so a full RLS review is needed.
2. **Billing.** A new Razorpay plan id, `plan in ('free','pro','business')`, per-organization entitlements in `effective_plan` and `plan_monthly_limit`, and webhook mapping. The webhook ordering and idempotency from Phase 4 stays as it is.
3. **Desktop.** A branch switcher. Printers and settings are already per PC.
4. **Legal and website.** Pricing page, terms (seat or branch definitions), and refund rules.
5. **Migration.** Existing shops become single-branch organizations, with no change for Free or Pro users.

Each step needs its own approval. None of it is implemented.
