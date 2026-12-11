// PrintMonk mark: a page coming out of a scan frame. Colours from @brand.
import { brand } from '@brand'

export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill={brand.colors.primary} />
      {/* scan-frame corners */}
      <path
        d="M14 24v-10h10M40 14h10v10M50 40v10H40M24 50H14V40"
        fill="none"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* page with folded corner */}
      <path d="M24 21h11l6 6v16H24z" fill="#fff" />
      <path d="M35 21v6h6" fill="none" stroke={brand.colors.primary} strokeWidth="2" strokeLinejoin="round" />
      <rect x="28" y="33" width="9" height="2.5" rx="1.25" fill={brand.colors.success} />
      <rect x="28" y="37.5" width="6" height="2.5" rx="1.25" fill={brand.colors.dark} opacity=".25" />
    </svg>
  )
}
