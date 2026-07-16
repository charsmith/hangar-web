/**
 * Tests for normalizeStepLabel from @/lib/utils/normalizeStepLabel.
 * RED phase — the module does not exist yet; all tests fail with module-not-found.
 */
import { describe, expect, it } from 'vitest'
import { normalizeStepLabel } from '@/lib/utils/normalizeStepLabel'

describe('normalizeStepLabel', () => {
  it('plain label with no separator — returned unchanged', () => {
    expect(normalizeStepLabel('plan')).toBe('plan')
  })

  it('strips suffix after em-dash with spaces', () => {
    expect(normalizeStepLabel('CI pre-flight — pnpm run quality must exit 0')).toBe('CI pre-flight')
  })

  it('strips suffix after spaced hyphen', () => {
    expect(normalizeStepLabel('CI pre-flight - pnpm run quality exit 0')).toBe('CI pre-flight')
  })

  it('ci-preflight (no spaces around hyphen) → returned unchanged', () => {
    expect(normalizeStepLabel('ci-preflight')).toBe('ci-preflight')
  })

  it('strips from FIRST separator only when multiple em-dashes present', () => {
    expect(normalizeStepLabel('a — b — c')).toBe('a')
  })

  it('handles label that ends immediately after separator (trim removes trailing space)', () => {
    expect(normalizeStepLabel('step — ')).toBe('step')
  })

  it('returns empty string unchanged', () => {
    expect(normalizeStepLabel('')).toBe('')
  })

  it('multiple spaces around separator are accepted', () => {
    expect(normalizeStepLabel('step  —  suffix')).toBe('step')
  })

  it('case-preserves the prefix', () => {
    expect(normalizeStepLabel('CI Pre-Flight — detail')).toBe('CI Pre-Flight')
  })
})
