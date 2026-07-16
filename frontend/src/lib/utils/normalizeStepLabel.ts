/**
 * Normalizes a step label by stripping the detail suffix that coordinators
 * append after ' — ' (em-dash with surrounding spaces) or ' - ' (spaced hyphen).
 *
 * Examples:
 *   "CI pre-flight — pnpm run quality must exit 0"  →  "CI pre-flight"
 *   "CI pre-flight - pnpm run quality exit 0"        →  "CI pre-flight"
 *   "plan"                                           →  "plan"
 *   "ci-preflight"                                   →  "ci-preflight"  (unspaced hyphen → unchanged)
 */
export function normalizeStepLabel(label: string): string {
  return label.replace(/\s+[—\-]\s+.*$/, '').trim()
}
