import type { ComsEvent } from '@/lib/types/run'

/** A real-time interval collapsed to a narrow visual band */
export interface SuspendBand {
  suspendMs: number
  resumeMs: number
  /** Collapsed visual width in px (default 40) */
  bandWidthPx: number
}

/** Complete description of how real time maps to SVG x-pixels */
export interface TimeScale {
  tMinMs: number
  tMaxMs: number
  /** Canvas width in px, excluding label column and right padding */
  availableWidthPx: number
  suspendBands: SuspendBand[]
}

/** A matched send/receive → reply pair for one worker agent */
export interface ActivityPair {
  /** The event that starts the worker's work (prefer `receive`, fall back to `send`) */
  sendOrReceiveEvent: ComsEvent
  /** The `reply` event from the same agent, same msg_id */
  replyEvent: ComsEvent
  /** The worker agent name (= replyEvent.from) */
  agentName: string
  /** The shared msg_id */
  msgId: string
}

export function buildSuspendBands(events: ComsEvent[], bandWidthPx = 40): SuspendBand[] {
  const sorted = [...events].sort(
    (a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime()
  )
  const bands: SuspendBand[] = []
  let pendingSuspendMs: number | null = null
  for (const e of sorted) {
    if (e.event === 'suspend' && pendingSuspendMs === null) {
      pendingSuspendMs = new Date(e.ts).getTime()
    } else if (e.event === 'resume' && pendingSuspendMs !== null) {
      bands.push({
        suspendMs: pendingSuspendMs,
        resumeMs: new Date(e.ts).getTime(),
        bandWidthPx,
      })
      pendingSuspendMs = null
    }
  }
  return bands
}

export function buildTimeScale(
  events: ComsEvent[],
  availableWidthPx: number,
  bandWidthPx = 40
): TimeScale {
  const timestamps = events
    .map((e) => new Date(e.ts).getTime())
    .filter((t) => Number.isFinite(t))
  const tMinMs = timestamps.length > 0 ? Math.min(...timestamps) : 0
  const tMaxMs = timestamps.length > 0 ? Math.max(...timestamps) : 0
  const suspendBands = buildSuspendBands(events, bandWidthPx)
  return { tMinMs, tMaxMs, availableWidthPx, suspendBands }
}

/**
 * Map a real timestamp (ms) to an SVG x coordinate.
 *
 * Suspend bands occupy exactly bandWidthPx pixels in the output.
 * Non-band time is scaled linearly across the remaining pixel space.
 * Returns availableWidthPx / 2 when the non-band time range is zero.
 */
export function timeToX(tsMs: number, scale: TimeScale): number {
  const { tMinMs, tMaxMs, availableWidthPx, suspendBands } = scale
  const totalRealMs = tMaxMs - tMinMs
  const collapsedMs = suspendBands.reduce((sum, b) => sum + (b.resumeMs - b.suspendMs), 0)
  const collapsedPx = suspendBands.reduce((sum, b) => sum + b.bandWidthPx, 0)
  const nonBandMs = totalRealMs - collapsedMs
  const nonBandPx = availableWidthPx - collapsedPx

  // Guard: zero or negative non-band time means we can't scale linearly
  if (nonBandMs <= 0) return availableWidthPx / 2

  const pxPerMs = nonBandPx / nonBandMs

  // Accumulate non-band elapsed ms and completed band pixels
  let nonBandElapsed = tsMs - tMinMs // will be reduced as we subtract band durations
  let completedBandPx = 0

  for (const band of suspendBands) {
    if (tsMs <= band.suspendMs) break
    if (tsMs >= band.resumeMs) {
      // Band fully before tsMs: remove real duration, add pixel width
      nonBandElapsed -= band.resumeMs - band.suspendMs
      completedBandPx += band.bandWidthPx
    } else {
      // tsMs is within this band
      const timeIntoBand = tsMs - band.suspendMs
      nonBandElapsed -= timeIntoBand // non-band elapsed up to band start
      const frac = timeIntoBand / (band.resumeMs - band.suspendMs)
      return nonBandElapsed * pxPerMs + completedBandPx + frac * band.bandWidthPx
    }
  }

  return nonBandElapsed * pxPerMs + completedBandPx
}

/** Returns agent names with coordinator first, then workers by join order. */
export function buildAgentOrder(events: ComsEvent[]): string[] {
  const allAgents = new Set<string>()
  const senders = new Set<string>()
  const receivers = new Set<string>()
  const sendCount = new Map<string, number>()
  const totalCount = new Map<string, number>()
  const joinTimes = new Map<string, number>()
  const firstTs = new Map<string, number>()
  const sendsByMsgId = new Map<string, ComsEvent>()
  const repliedMsgIds = new Set<string>()
  let firstJoinMs = Infinity

  for (const e of events) {
    allAgents.add(e.from)
    const ts = new Date(e.ts).getTime()
    if (!firstTs.has(e.from) || ts < firstTs.get(e.from)!) firstTs.set(e.from, ts)
    totalCount.set(e.from, (totalCount.get(e.from) ?? 0) + 1)
    if (e.event === 'send') {
      senders.add(e.from)
      sendCount.set(e.from, (sendCount.get(e.from) ?? 0) + 1)
      if (e.to) receivers.add(e.to)
      if (e.msg_id) sendsByMsgId.set(e.msg_id, e)
    }
    if (e.event === 'reply' && e.msg_id) {
      repliedMsgIds.add(e.msg_id)
    }
    if (e.event === 'join') {
      if (!joinTimes.has(e.from)) joinTimes.set(e.from, ts)
      if (ts < firstJoinMs) firstJoinMs = ts
    }
  }

  // Agents whose sends received replies — strong coordinator signal
  const hasSentWithReplies = new Set<string>()
  for (const msgId of repliedMsgIds) {
    const send = sendsByMsgId.get(msgId)
    if (send) hasSentWithReplies.add(send.from)
  }

  // Primary candidates: send but never targeted as receiver
  const primaryCandidates = [...senders].filter((a) => !receivers.has(a))

  let coordinator = ''

  // Tier 1: confirmed by reply
  const confirmed = primaryCandidates.filter((a) => hasSentWithReplies.has(a))
  if (confirmed.length === 1) {
    coordinator = confirmed[0]
  } else if (confirmed.length > 1) {
    coordinator = [...confirmed].sort(
      (a, b) => (sendCount.get(b) ?? 0) - (sendCount.get(a) ?? 0)
    )[0]
  } else {
    // Tier 2: sent before first join event (pre-join sender = likely coordinator)
    const preJoin = primaryCandidates.filter(
      (a) => (firstTs.get(a) ?? Infinity) < firstJoinMs || !Number.isFinite(firstJoinMs)
    )
    if (preJoin.length === 1) {
      coordinator = preJoin[0]
    } else if (preJoin.length > 1) {
      coordinator = [...preJoin].sort(
        (a, b) => (sendCount.get(b) ?? 0) - (sendCount.get(a) ?? 0)
      )[0]
    }
  }

  // Fallback: agent with most total events
  if (!coordinator) {
    coordinator =
      [...allAgents].sort(
        (a, b) => (totalCount.get(b) ?? 0) - (totalCount.get(a) ?? 0)
      )[0] ?? ''
  }

  const workers = [...allAgents]
    .filter((a) => a !== coordinator)
    .sort((a, b) => {
      const jA = joinTimes.get(a)
      const jB = joinTimes.get(b)
      if (jA !== undefined && jB !== undefined) return jA - jB
      if (jA !== undefined) return -1
      if (jB !== undefined) return 1
      return (firstTs.get(a) ?? 0) - (firstTs.get(b) ?? 0)
    })

  return coordinator ? [coordinator, ...workers] : workers
}

/** Returns matched receive→reply (or send→reply) pairs, keyed by msg_id. */
export function buildActivityPairs(events: ComsEvent[]): ActivityPair[] {
  const replies = new Map<string, ComsEvent>()
  const receives = new Map<string, ComsEvent>()
  const sends = new Map<string, ComsEvent>()

  for (const e of events) {
    if (e.event === 'reply' && e.msg_id) replies.set(e.msg_id, e)
    if (e.event === 'receive' && e.msg_id) receives.set(e.msg_id, e)
    if (e.event === 'send' && e.msg_id) sends.set(e.msg_id, e)
  }

  const pairs: ActivityPair[] = []
  for (const [msgId, reply] of replies) {
    const startEvent = receives.get(msgId) ?? sends.get(msgId)
    if (!startEvent) continue
    pairs.push({
      sendOrReceiveEvent: startEvent,
      replyEvent: reply,
      agentName: reply.from,
      msgId,
    })
  }
  return pairs
}
