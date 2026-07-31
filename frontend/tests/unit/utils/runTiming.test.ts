import { describe, expect, it } from 'vitest'
import { isValidTimestamp, resolveActualRunTiming } from '@/lib/utils/runTiming'

describe('run timing validation', () => {
  it.each([
    '2026-07-11T00:00:00Z',
    '2026-07-11T02:00:00+02:00',
    '2026-07-10T19:00:00-05:00',
  ])('accepts valid ISO timestamps with timezone %s', (value) => {
    expect(isValidTimestamp(value)).toBe(true)
  })

  it.each([undefined, null, '', 'not-a-date', '2026-02-30T00:00:00Z', 'NaN'])('rejects missing or malformed timestamp %s', (value) => {
    expect(isValidTimestamp(value)).toBe(false)
  })

  it('computes a nonnegative duration from valid start and completion in different offsets', () => {
    expect(resolveActualRunTiming('2026-07-11T00:00:00Z', '2026-07-11T02:00:01+02:00')).toEqual({
      completedAt: new Date('2026-07-11T02:00:01+02:00'),
      durationMs: 1_000,
    })
  })

  it('retains valid completion while omitting duration when start is invalid', () => {
    expect(resolveActualRunTiming('bad-start', '2026-07-11T00:00:00Z')).toEqual({
      completedAt: new Date('2026-07-11T00:00:00Z'),
      durationMs: null,
    })
  })

  it.each([
    ['2026-07-11T00:00:00Z', undefined],
    ['2026-07-11T00:00:00Z', 'bad-completion'],
    ['2026-07-11T00:00:01Z', '2026-07-11T00:00:00Z'],
  ])('omits duration for missing, invalid, or negative timing', (started, completed) => {
    const timing = resolveActualRunTiming(started, completed)
    expect(timing.durationMs).toBeNull()
    expect(timing.completedAt).toBeNull()
  })

  it.each([
    ['2026-07-11T00:00:00Z', '2026-07-11T00:00:00Z'],
    ['2026-07-11T00:00:00Z', '2026-07-11T00:00:00.001Z'],
  ])('accepts zero and positive finite durations', (started, completed) => {
    expect(resolveActualRunTiming(started, completed).durationMs).toBeGreaterThanOrEqual(0)
  })
})
