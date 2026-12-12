// Feature flags for work that is specified but NOT approved for release.
// Everything here is off. Turning a flag on needs a separate approval, plus
// the database, billing and legal work listed in docs/product/SPEC-BUSINESS-PLAN.md.
//
// The live plans stay exactly: Free (100 jobs/month) and Pro (10,000 jobs/month,
// Rs 199/month or Rs 1,499/year). There is no Starter plan.

export const FEATURES = {
  /** Several counters/branches under one owner account. Spec only. */
  multiBranch: false,
  /** Business plan (proposed Rs 499/month, multi-branch). Spec only. */
  businessPlan: false,
} as const

export type FeatureName = keyof typeof FEATURES

export function isEnabled(name: FeatureName): boolean {
  return FEATURES[name] === true
}

/** Proposal under review; never shown in the product while the flag is off. */
export const PROPOSED_BUSINESS_PLAN = {
  status: 'proposed',
  monthlyPricePaise: 49900,
  branchesIncluded: 3,
} as const
