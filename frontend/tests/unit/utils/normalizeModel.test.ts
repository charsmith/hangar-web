import { describe, expect, it } from 'vitest'

// normalizeModelName lives at @/lib/utils/normalizeModel — not yet implemented.
// All tests here are expected to FAIL until the implementation is written.

async function normalize(): Promise<(slug: string) => string> {
  const mod = (await import('@/lib/utils/normalizeModel')) as {
    normalizeModelName: (slug: string) => string
  }
  return mod.normalizeModelName
}

describe('normalizeModelName', () => {
  it('strips "anthropic/" prefix from model string', async () => {
    const normalizeModelName = await normalize()
    // After stripping prefix, the result should NOT contain "anthropic/"
    const result = normalizeModelName('anthropic/claude-sonnet-4-6')
    expect(result).not.toContain('anthropic/')
  })

  it('maps "claude-sonnet-4-6" (no prefix) to "Sonnet 4.6"', async () => {
    const normalizeModelName = await normalize()
    expect(normalizeModelName('claude-sonnet-4-6')).toBe('Sonnet 4.6')
  })

  it('maps "anthropic/claude-sonnet-4-6" (with prefix) to "Sonnet 4.6"', async () => {
    const normalizeModelName = await normalize()
    expect(normalizeModelName('anthropic/claude-sonnet-4-6')).toBe('Sonnet 4.6')
  })

  it('maps "claude-opus-4-8" to "Opus 4"', async () => {
    const normalizeModelName = await normalize()
    expect(normalizeModelName('claude-opus-4-8')).toBe('Opus 4')
  })

  it('maps "claude-haiku-4-5" to "Haiku 4.5"', async () => {
    const normalizeModelName = await normalize()
    expect(normalizeModelName('claude-haiku-4-5')).toBe('Haiku 4.5')
  })

  it('returns unknown slug unchanged after prefix strip', async () => {
    const normalizeModelName = await normalize()
    // "some-unknown-model" has no prefix to strip, and no known mapping → returned as-is
    expect(normalizeModelName('some-unknown-model')).toBe('some-unknown-model')
  })

  it('handles string that is only the prefix "anthropic/" — returns empty string after trim', async () => {
    const normalizeModelName = await normalize()
    // Strips prefix, leaving empty string; trim produces ""
    expect(normalizeModelName('anthropic/')).toBe('')
  })

  it('handles leading/trailing whitespace in slug after prefix strip (trim behavior)', async () => {
    const normalizeModelName = await normalize()
    // After stripping "anthropic/" we get " claude-sonnet-4-6 " — should trim before lookup
    expect(normalizeModelName('anthropic/ claude-sonnet-4-6 ')).toBe('Sonnet 4.6')
  })

  it('returns already-friendly name (not in lookup) unchanged', async () => {
    const normalizeModelName = await normalize()
    // A string that looks like a display name and has no prefix — passed through
    expect(normalizeModelName('gpt-4o-mini')).toBe('gpt-4o-mini')
  })
})
