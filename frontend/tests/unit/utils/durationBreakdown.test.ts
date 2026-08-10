import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DisplayStatus } from '@/lib/types/run'
import { deriveRunDurationBreakdown } from '@/lib/utils/durationBreakdown'

const START = '2026-07-11T10:00:00.000Z'
const END = '2026-07-11T10:10:00.000Z'
const NOW = Date.parse('2026-07-11T10:20:00.000Z')
const interval = (startedAt: unknown, completedAt: unknown) => ({ startedAt, completedAt })

function derive(overrides: Partial<Parameters<typeof deriveRunDurationBreakdown>[0]> = {}) {
  return deriveRunDurationBreakdown({
    status: 'completed',
    started: START,
    completed: END,
    nowMs: NOW,
    ...overrides,
  })
}

describe('deriveRunDurationBreakdown', () => {
  it('uses producer timestamps for an exact completed wall-clock duration', () => {
    const result = derive()
    expect(result.wallClockMs).toBe(600_000)
    expect(result.wallClockQuality).toBe('exact')
    expect(result.wallClockSource).toBe('manifest')
  })

  it('represents an equal start and completion as an exact zero duration', () => {
    const result = derive({ started: START, completed: START })
    expect(result.wallClockMs).toBe(0)
    expect(result.idleMs).toBeNull()
    expect(result.processingMs).toBeNull()
  })

  it.each(['starting', 'running', 'suspended'] as DisplayStatus[])('uses start-to-now as a heuristic wall duration for %s', (status) => {
    const result = derive({ status, completed: null })
    expect(result.wallClockMs).toBe(1_200_000)
    expect(result.wallClockQuality).toBe('heuristic')
    expect(result.wallClockSource).toBe('manifest')
  })

  it.each(['starting', 'running', 'suspended'] as DisplayStatus[])('gives valid completion precedence over live now for %s', (status) => {
    const result = derive({ status, completed: END, nowMs: Date.parse('2026-07-11T11:00:00.000Z') })
    expect(result.wallClockMs).toBe(600_000)
    expect(result.wallClockQuality).toBe('exact')
  })

  it('includes suspension gaps in the suspended wall-clock estimate', () => {
    const result = derive({ status: 'suspended', completed: null, nowMs: NOW })
    expect(result.wallClockMs).toBe(1_200_000)
  })

  it.each(['starting', 'running', 'suspended'] as DisplayStatus[])('falls back to live wall time when %s has an invalid completion timestamp', (status) => {
    const result = derive({ status, completed: 'not-a-timestamp', nowMs: NOW })
    expect(result.wallClockMs).toBe(1_200_000)
    expect(result.wallClockQuality).toBe('heuristic')
  })

  it.each(['failed', 'killed', 'completed', 'partial', 'rejected'] as DisplayStatus[])('does not use now for terminal %s without completion', (status) => {
    const result = derive({ status, completed: null })
    expect(result.wallClockMs).toBeNull()
    expect(result.wallClockQuality).toBe('unavailable')
  })

  it('allows an active run to have zero live wall duration at its start instant', () => {
    expect(derive({ status: 'running', completed: null, nowMs: Date.parse(START) }).wallClockMs).toBe(0)
  })

  it('rejects a non-finite now for live wall time', () => {
    const result = derive({ status: 'running', completed: null, nowMs: Number.NaN })
    expect(result.wallClockMs).toBeNull()
    expect(result.wallClockQuality).toBe('unavailable')
  })

  it('keeps completed wall time exact even when now is non-finite', () => {
    expect(derive({ nowMs: Number.POSITIVE_INFINITY }).wallClockMs).toBe(600_000)
  })

  it.each([
    { started: 'not-a-date', completed: END },
    { started: START, completed: 'not-a-date' },
    { started: END, completed: START },
  ])('does not produce a wall duration for invalid or backwards boundaries', (boundaries) => {
    const result = derive(boundaries)
    expect(result.wallClockMs).toBeNull()
    expect(result.idleMs).toBeNull()
  })

  it('merges overlapping processing intervals instead of summing concurrent work', () => {
    const result = derive({
      processingIntervals: [
        interval('2026-07-11T10:01:00.000Z', '2026-07-11T10:04:00.000Z'),
        interval('2026-07-11T10:03:00.000Z', '2026-07-11T10:06:00.000Z'),
      ],
    })
    expect(result.processingMs).toBe(300_000)
    expect(result.idleMs).toBe(300_000)
  })

  it('merges adjacent processing intervals as one continuous active span', () => {
    const result = derive({
      processingIntervals: [
        interval('2026-07-11T10:01:00.000Z', '2026-07-11T10:02:00.000Z'),
        interval('2026-07-11T10:02:00.000Z', '2026-07-11T10:03:00.000Z'),
      ],
    })
    expect(result.processingMs).toBe(120_000)
  })

  it('clips intervals to the manifest wall range and discards fully outside intervals', () => {
    const result = derive({
      processingIntervals: [
        interval('2026-07-11T09:55:00.000Z', '2026-07-11T10:02:00.000Z'),
        interval('2026-07-11T10:08:00.000Z', '2026-07-11T10:20:00.000Z'),
        interval('2026-07-11T09:00:00.000Z', '2026-07-11T09:10:00.000Z'),
      ],
    })
    expect(result.processingMs).toBe(240_000)
    expect(result.idleMs).toBe(360_000)
  })

  it('derives processing without wall boundaries but leaves idle unavailable', () => {
    const result = derive({
      started: 'bad-start',
      completed: null,
      processingIntervals: [interval('2026-07-11T10:01:00.000Z', '2026-07-11T10:04:00.000Z')],
    })
    expect(result.wallClockMs).toBeNull()
    expect(result.processingMs).toBe(180_000)
    expect(result.processingQuality).toBe('heuristic')
    expect(result.processingSource).toBe('task-ledger')
    expect(result.idleMs).toBeNull()
  })

  it('accepts a zero-length processing interval as zero active time', () => {
    const result = derive({
      processingIntervals: [interval('2026-07-11T10:02:00.000Z', '2026-07-11T10:02:00.000Z')],
    })
    expect(result.processingMs).toBe(0)
    expect(result.idleMs).toBe(600_000)
  })

  it('ignores malformed, incomplete, negative, and non-finite intervals safely', () => {
    const result = derive({
      processingIntervals: [
        interval(undefined, END),
        interval('bad', END),
        interval('2026-07-11T10:05:00.000Z', '2026-07-11T10:04:00.000Z'),
        interval(Number.NaN, Number.POSITIVE_INFINITY),
        interval(null, null),
      ],
    })
    expect(result.processingMs).toBeNull()
    expect(result.idleMs).toBeNull()
    expect(JSON.stringify(result)).not.toMatch(/NaN|Infinity/)
  })

  it('uses reported member processing as a heuristic fallback when no intervals exist', () => {
    const result = derive({ reportedProcessingMs: 120_000 })
    expect(result.processingMs).toBe(120_000)
    expect(result.processingQuality).toBe('heuristic')
    expect(result.processingSource).toBe('member-usage')
    expect(result.idleMs).toBe(480_000)
  })

  it('caps reported processing at wall duration and never produces negative idle', () => {
    const result = derive({ reportedProcessingMs: 900_000 })
    expect(result.processingMs).toBe(600_000)
    expect(result.idleMs).toBe(0)
  })

  it('does not cap reported processing when wall boundaries are unavailable', () => {
    const result = derive({ started: 'bad-start', completed: null, reportedProcessingMs: 900_000 })
    expect(result.processingMs).toBe(900_000)
    expect(result.idleMs).toBeNull()
  })

  it('returns unavailable metrics rather than inferring all wall time as idle with no evidence', () => {
    const result = derive()
    expect(result.processingMs).toBeNull()
    expect(result.idleMs).toBeNull()
    expect(result.processingQuality).toBe('unavailable')
    expect(result.idleQuality).toBe('unavailable')
    expect(result.processingSource).toBe('none')
    expect(result.idleSource).toBe('none')
  })

  it('preserves the wall-minus-processing invariant for finite nonnegative values', () => {
    const result = derive({
      processingIntervals: [interval('2026-07-11T10:01:00.000Z', '2026-07-11T10:04:00.000Z')],
    })
    expect(result.wallClockMs).toBeGreaterThanOrEqual(0)
    expect(result.processingMs).toBeGreaterThanOrEqual(0)
    expect(result.idleMs).toBe(result.wallClockMs! - result.processingMs!)
  })

  it('always returns the complete unavailable object for invalid input', () => {
    expect(derive({ started: undefined, completed: undefined, nowMs: Number.NaN })).toEqual({
      wallClockMs: null,
      processingMs: null,
      idleMs: null,
      wallClockQuality: 'unavailable',
      processingQuality: 'unavailable',
      idleQuality: 'unavailable',
      wallClockSource: 'none',
      processingSource: 'none',
      idleSource: 'none',
    })
  })
})

describe('future harness timing contract', () => {
  it('documents a proposed versioned timing contract without claiming current consumption', () => {
    const docs = fs.readFileSync(path.resolve(process.cwd(), '../docs/job-duration.md'), 'utf8')
    expect(docs).toMatch(/proposed future/i)
    expect(docs).toMatch(/schemaVersion\s*[:=]\s*1/)
    expect(docs).toMatch(/processingIntervals/)
    expect(docs).toMatch(/unknown schema.*non-authoritative/i)
    expect(docs).toMatch(/task-ledger.*member usage/i)
  })

  it('keeps unknown future schema and harness source out of current derivation', () => {
    const result = derive({
      processingIntervals: [],
      reportedProcessingMs: undefined,
    })
    expect(result.processingMs).toBeNull()
    expect(result.processingSource).not.toBe('harness')
  })
})
