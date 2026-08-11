/**
 * Tests for pure utility functions in @/lib/utils/timeScale.
 * RED phase — the module does not exist yet; tests fail with "module not found".
 */
import { describe, expect, it } from 'vitest'
import type { ComsEvent } from '@/lib/types/run'
import {
  buildActivityPairs,
  buildAgentOrder,
  buildSuspendBands,
  buildTimeScale,
  timeToX,
} from '@/lib/utils/timeScale'

// ─── helpers ────────────────────────────────────────────────────────────────

const BASE_MS = 1_735_689_600_000 // 2026-01-01T00:00:00.000Z

function makeEvent(overrides: Partial<ComsEvent> & { tsOffsetMs?: number } = {}): ComsEvent {
  const { tsOffsetMs = 0, ...rest } = overrides
  return {
    ts: new Date(BASE_MS + tsOffsetMs).toISOString(),
    event: 'send',
    from: 'agent-a',
    ...rest,
  }
}

function suspend(tsOffsetMs: number): ComsEvent {
  return makeEvent({ tsOffsetMs, event: 'suspend' as ComsEvent['event'], from: 'coordinator' })
}

function resume(tsOffsetMs: number): ComsEvent {
  return makeEvent({ tsOffsetMs, event: 'resume' as ComsEvent['event'], from: 'coordinator' })
}

// ─── buildTimeScale ──────────────────────────────────────────────────────────

describe('buildTimeScale', () => {
  it('tMinMs from earliest ts', () => {
    const events = [makeEvent({ tsOffsetMs: 5_000 }), makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 10_000 })]
    const scale = buildTimeScale(events, 1_000)
    expect(scale.tMinMs).toBe(BASE_MS)
  })

  it('tMaxMs from latest ts', () => {
    const events = [makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 5_000 }), makeEvent({ tsOffsetMs: 10_000 })]
    const scale = buildTimeScale(events, 1_000)
    expect(scale.tMaxMs).toBe(BASE_MS + 10_000)
  })
})

// ─── timeToX: basic linear mapping ──────────────────────────────────────────

describe('timeToX', () => {
  it('first event maps to 0', () => {
    const events = [makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 1_000 }), makeEvent({ tsOffsetMs: 2_000 })]
    const scale = buildTimeScale(events, 1_000)
    expect(timeToX(BASE_MS, scale)).toBe(0)
  })

  it('last event maps to availableWidthPx', () => {
    const events = [makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 1_000 }), makeEvent({ tsOffsetMs: 2_000 })]
    const scale = buildTimeScale(events, 1_000)
    expect(timeToX(BASE_MS + 2_000, scale)).toBe(1_000)
  })

  it('midpoint maps to ~availableWidthPx / 2 (no suspends)', () => {
    const events = [makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 1_000 }), makeEvent({ tsOffsetMs: 2_000 })]
    const scale = buildTimeScale(events, 1_000)
    expect(timeToX(BASE_MS + 1_000, scale)).toBeCloseTo(500, 0)
  })

  it('is linear when no suspend bands', () => {
    // 8 000 ms range → 800 px total; 2 000 ms → 200 px; 4 000 ms → 400 px
    const events = [
      makeEvent({ tsOffsetMs: 0 }),
      makeEvent({ tsOffsetMs: 2_000 }),
      makeEvent({ tsOffsetMs: 4_000 }),
      makeEvent({ tsOffsetMs: 8_000 }),
    ]
    const scale = buildTimeScale(events, 800)
    expect(timeToX(BASE_MS + 2_000, scale)).toBeCloseTo(200, 0)
    expect(timeToX(BASE_MS + 4_000, scale)).toBeCloseTo(400, 0)
  })

  it('returns availableWidthPx / 2 when all events same timestamp', () => {
    const ts = new Date(BASE_MS).toISOString()
    const events: ComsEvent[] = [
      { ts, event: 'send', from: 'a' },
      { ts, event: 'receive', from: 'b' },
    ]
    const scale = buildTimeScale(events, 600)
    expect(timeToX(BASE_MS, scale)).toBe(300)
  })

  it('effectivePxDomain <= 0 guard → returns availableWidthPx / 2', () => {
    // Single event at tMinMs=tMaxMs
    const events = [makeEvent({ tsOffsetMs: 0 })]
    const scale = buildTimeScale(events, 800)
    expect(timeToX(BASE_MS, scale)).toBe(400)
  })
})

// ─── buildSuspendBands ───────────────────────────────────────────────────────

describe('buildSuspendBands', () => {
  it('returns [] when no suspend/resume events', () => {
    const events = [
      makeEvent({ tsOffsetMs: 0, event: 'send' }),
      makeEvent({ tsOffsetMs: 1_000, event: 'receive' }),
      makeEvent({ tsOffsetMs: 2_000, event: 'join' }),
    ]
    expect(buildSuspendBands(events)).toEqual([])
  })

  it('extracts one band from paired suspend+resume events', () => {
    const events = [
      makeEvent({ tsOffsetMs: 0 }),
      suspend(1_000),
      resume(3_000),
      makeEvent({ tsOffsetMs: 4_000 }),
    ]
    const bands = buildSuspendBands(events, 50)
    expect(bands).toHaveLength(1)
    expect(bands[0].suspendMs).toBe(BASE_MS + 1_000)
    expect(bands[0].resumeMs).toBe(BASE_MS + 3_000)
    expect(bands[0].bandWidthPx).toBe(50)
  })
})

// ─── timeToX: suspend band integration ──────────────────────────────────────

describe('timeToX with suspend bands', () => {
  it('event before suspend band is unaffected relative to pre-band peers', () => {
    // Pre-band events maintain their relative order
    const events = [
      makeEvent({ tsOffsetMs: 0 }),
      makeEvent({ tsOffsetMs: 500 }),
      suspend(1_000),
      resume(5_000),
      makeEvent({ tsOffsetMs: 6_000 }),
    ]
    const scale = buildTimeScale(events, 1_000, 0)
    const x0 = timeToX(BASE_MS, scale)
    const x500 = timeToX(BASE_MS + 500, scale)
    const xSuspend = timeToX(BASE_MS + 1_000, scale)
    expect(x0).toBe(0)
    expect(x500).toBeGreaterThan(x0)
    expect(x500).toBeLessThan(xSuspend)
  })

  it('event exactly at resumeMs is placed at suspendMs_x + bandWidthPx', () => {
    // The band spans exactly bandWidthPx pixels
    const BAND_PX = 20
    const events = [
      makeEvent({ tsOffsetMs: 0 }),
      suspend(1_000),
      resume(3_000),
      makeEvent({ tsOffsetMs: 4_000 }),
    ]
    const scale = buildTimeScale(events, 1_000, BAND_PX)
    const xSuspend = timeToX(BASE_MS + 1_000, scale)
    const xResume = timeToX(BASE_MS + 3_000, scale)
    expect(xResume - xSuspend).toBe(BAND_PX)
  })

  it('event after resumeMs is shifted left compared to uncompressed timeline', () => {
    // Same tMin/tMax in both scales; band compression shifts post-resume events left
    const scaleNoBand = buildTimeScale(
      [makeEvent({ tsOffsetMs: 0 }), makeEvent({ tsOffsetMs: 10_000 })],
      1_000
    )
    const scaleWithBand = buildTimeScale(
      [
        makeEvent({ tsOffsetMs: 0 }),
        suspend(2_000),
        resume(8_000),
        makeEvent({ tsOffsetMs: 10_000 }),
      ],
      1_000,
      100
    )
    const xNo = timeToX(BASE_MS + 9_000, scaleNoBand)
    const xWith = timeToX(BASE_MS + 9_000, scaleWithBand)
    expect(xWith).toBeLessThan(xNo)
  })

  it('maps a timestamp inside a suspend band proportionally across the collapsed width', () => {
    const scale = buildTimeScale([makeEvent({ tsOffsetMs: 0 }), suspend(1_000), resume(3_000), makeEvent({ tsOffsetMs: 4_000 })], 1_000, 100)
    const start = timeToX(BASE_MS + 1_000, scale)
    const middle = timeToX(BASE_MS + 2_000, scale)
    const end = timeToX(BASE_MS + 3_000, scale)
    expect(middle).toBeCloseTo(start + 50, 5)
    expect(end - start).toBe(100)
  })

  it('uses zero timestamps and no bands when all event timestamps are invalid', () => {
    const scale = buildTimeScale([{ ts: 'invalid', event: 'send', from: 'a' }], 500)
    expect(scale.tMinMs).toBe(0)
    expect(scale.tMaxMs).toBe(0)
    expect(scale.suspendBands).toEqual([])
    expect(timeToX(0, scale)).toBe(250)
  })
})

// ─── buildAgentOrder ────────────────────────────────────────────────────────

describe('buildAgentOrder', () => {
  it('coordinator first (sends but never receives)', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 100, event: 'join', from: 'worker-a' }),
      makeEvent({ tsOffsetMs: 200, event: 'receive', from: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 300, event: 'reply', from: 'worker-a', msg_id: 'm1' }),
    ]
    const order = buildAgentOrder(events)
    expect(order[0]).toBe('coordinator')
    expect(order).toContain('worker-a')
  })

  it('workers sorted by first join event ts', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 500, event: 'join', from: 'worker-b' }), // joins first
      makeEvent({ tsOffsetMs: 1_000, event: 'join', from: 'worker-a' }), // joins second
    ]
    const order = buildAgentOrder(events)
    expect(order.indexOf('worker-b')).toBeLessThan(order.indexOf('worker-a'))
  })

  it('agents without join event appended at end', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'join', from: 'worker-a' }),
      makeEvent({ tsOffsetMs: 100, event: 'send', from: 'observer', to: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 200, event: 'receive', from: 'worker-a', msg_id: 'm1' }),
    ]
    const order = buildAgentOrder(events)
    // worker-a joined; observer did not → observer comes after worker-a
    expect(order.indexOf('worker-a')).toBeLessThan(order.indexOf('observer'))
  })

  it('chooses the higher-volume coordinator when multiple senders have replies', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'a', to: 'worker', msg_id: 'a1' }),
      makeEvent({ tsOffsetMs: 1, event: 'send', from: 'a', to: 'worker', msg_id: 'a2' }),
      makeEvent({ tsOffsetMs: 2, event: 'send', from: 'b', to: 'worker', msg_id: 'b1' }),
      makeEvent({ tsOffsetMs: 10, event: 'reply', from: 'worker', msg_id: 'a1' }),
      makeEvent({ tsOffsetMs: 11, event: 'reply', from: 'worker', msg_id: 'a2' }),
      makeEvent({ tsOffsetMs: 12, event: 'reply', from: 'worker', msg_id: 'b1' }),
    ]
    expect(buildAgentOrder(events)[0]).toBe('a')
  })

  it('uses pre-join sender tiers when no sender has a reply', () => {
    const multiplePreJoin = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'a', to: 'worker' }),
      makeEvent({ tsOffsetMs: 1, event: 'send', from: 'a', to: 'worker' }),
      makeEvent({ tsOffsetMs: 2, event: 'send', from: 'b', to: 'worker' }),
      makeEvent({ tsOffsetMs: 100, event: 'join', from: 'worker' }),
    ]
    expect(buildAgentOrder(multiplePreJoin)[0]).toBe('a')

    const onePreJoin = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'a', to: 'worker' }),
      makeEvent({ tsOffsetMs: 100, event: 'join', from: 'worker' }),
      makeEvent({ tsOffsetMs: 200, event: 'send', from: 'b', to: 'worker' }),
    ]
    expect(buildAgentOrder(onePreJoin)[0]).toBe('a')
  })

  it('orders workers across joined and unjoined timing combinations', () => {
    const bothUnjoined = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-a' }),
      makeEvent({ tsOffsetMs: 1, event: 'send', from: 'coordinator', to: 'worker-b' }),
      makeEvent({ tsOffsetMs: 2, event: 'receive', from: 'worker-a' }),
      makeEvent({ tsOffsetMs: 3, event: 'receive', from: 'worker-b' }),
    ]
    expect(buildAgentOrder(bothUnjoined)[0]).toBe('coordinator')

    const oneJoined = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-b' }),
      makeEvent({ tsOffsetMs: 1, event: 'send', from: 'coordinator', to: 'worker-a' }),
      makeEvent({ tsOffsetMs: 2, event: 'join', from: 'worker-a' }),
      makeEvent({ tsOffsetMs: 3, event: 'receive', from: 'worker-b' }),
    ]
    expect(buildAgentOrder(oneJoined)[0]).toBe('coordinator')
  })

  it('falls back to the most active agent when no sender is a coordinator candidate', () => {
    const events = [
      makeEvent({ tsOffsetMs: 0, event: 'receive', from: 'a', msg_id: 'x' }),
      makeEvent({ tsOffsetMs: 1, event: 'receive', from: 'b', msg_id: 'x' }),
    ]
    expect(buildAgentOrder(events)[0]).toBe('a')
  })
})

// ─── buildActivityPairs ──────────────────────────────────────────────────────

describe('buildActivityPairs', () => {
  it('pairs receive + reply by msg_id', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 100, event: 'receive', from: 'worker-a', msg_id: 'm1' }),
      makeEvent({ tsOffsetMs: 500, event: 'reply', from: 'worker-a', msg_id: 'm1' }),
    ]
    const pairs = buildActivityPairs(events)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].msgId).toBe('m1')
  })

  it('unpaired receive (no reply) and orphan reply are excluded from result', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 100, event: 'receive', from: 'worker-a', msg_id: 'm-no-reply' }),
      makeEvent({ tsOffsetMs: 200, event: 'reply', from: 'worker-a', msg_id: 'orphan' }),
    ]
    expect(buildActivityPairs(events)).toHaveLength(0)
  })

  it('falls back to send+reply when no receive event for that msg_id', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'm2' }),
      makeEvent({ tsOffsetMs: 800, event: 'reply', from: 'worker-a', msg_id: 'm2' }),
    ]
    const pairs = buildActivityPairs(events)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].msgId).toBe('m2')
  })

  it('returns ActivityPair with correct msgId and agentName', () => {
    const events: ComsEvent[] = [
      makeEvent({ tsOffsetMs: 0, event: 'send', from: 'coordinator', to: 'worker-b', msg_id: 'm3' }),
      makeEvent({ tsOffsetMs: 200, event: 'receive', from: 'worker-b', msg_id: 'm3' }),
      makeEvent({ tsOffsetMs: 900, event: 'reply', from: 'worker-b', msg_id: 'm3' }),
    ]
    const pairs = buildActivityPairs(events)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].agentName).toBe('worker-b')
    expect(pairs[0].msgId).toBe('m3')
    expect(pairs[0].replyEvent.event).toBe('reply')
  })
})
