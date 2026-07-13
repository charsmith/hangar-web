'use client'

import { useRef, useState, useEffect, useCallback } from 'react'
import { format } from 'date-fns'
import type { ComsEvent } from '@/lib/types/run'
import type { StepStats, TaskSubtask } from '@/lib/types/task'
import {
  buildTimeScale,
  timeToX,
  buildAgentOrder,
  buildActivityPairs,
  buildSuspendBands,
  type ActivityPair,
} from '@/lib/utils/timeScale'

const LABEL_WIDTH = 120
const PAD_RIGHT = 20
const PAD_TOP = 20
const PAD_BOTTOM = 36
const ROW_HEIGHT = 48
const BLOCK_INSET = 10
const BLOCK_HEIGHT = ROW_HEIGHT - 2 * BLOCK_INSET

export interface ComsTimelineProps {
  events: ComsEvent[]
  onEventClick: (event: ComsEvent) => void
  highlightedMsgId?: string
  stepStats?: StepStats
  tasks?: TaskSubtask[]
}

function getBlockFill(
  pair: ActivityPair,
  msgIdToStep: Map<string, string>,
  stepStats: StepStats | undefined
): string {
  const step = pair.msgId ? msgIdToStep.get(pair.msgId) : undefined
  const stat = step ? stepStats?.[step] : undefined
  if (!stat) return 'oklch(0.65 0.20 250)'
  const durationMs =
    new Date(pair.replyEvent.ts).getTime() - new Date(pair.sendOrReceiveEvent.ts).getTime()
  if (durationMs > stat.slowThresholdMs) return 'oklch(0.65 0.22 27)'
  if (durationMs > stat.p75Ms) return 'oklch(0.80 0.17 80)'
  return 'oklch(0.65 0.20 250)'
}

function formatSuspendDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`
}

export function ComsTimeline({
  events,
  onEventClick,
  highlightedMsgId,
  stepStats,
  tasks,
}: ComsTimelineProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    if (typeof ResizeObserver === 'undefined') {
      setWidth(el.clientWidth || 800)
      return
    }
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    ro.observe(el)
    setWidth(el.clientWidth || 800)
    return () => ro.disconnect()
  }, [])

  const availableWidth = Math.max(100, width - LABEL_WIDTH - PAD_RIGHT)
  const agentOrder = buildAgentOrder(events)
  const scale = buildTimeScale(events, availableWidth)
  const pairs = buildActivityPairs(events)
  const suspendBands = buildSuspendBands(events, 40)

  const msgIdToStep = new Map<string, string>(
    (tasks ?? [])
      .filter((s) => s.msg_id)
      .map((s) => [s.msg_id!, s.step])
  )

  const svgWidth = LABEL_WIDTH + availableWidth + PAD_RIGHT
  const agentCount = Math.max(1, agentOrder.length)
  const svgHeight = PAD_TOP + agentCount * ROW_HEIGHT + PAD_BOTTOM

  const yLaneTop = (idx: number) => PAD_TOP + idx * ROW_HEIGHT
  const yLaneMid = (idx: number) => yLaneTop(idx) + ROW_HEIGHT / 2

  const txToX = useCallback(
    (ts: string) => LABEL_WIDTH + timeToX(new Date(ts).getTime(), scale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scale.tMinMs, scale.tMaxMs, scale.availableWidthPx]
  )

  // Build message lines: send → receive (diagonal to worker)
  const coordinatorIdx = 0
  const messageLines = pairs
    .map((pair) => {
      const workerIdx = agentOrder.indexOf(pair.agentName)
      if (workerIdx === -1 || workerIdx === coordinatorIdx) return null
      const x1 = txToX(pair.sendOrReceiveEvent.ts)
      const x2 = txToX(pair.replyEvent.ts)
      return {
        x1,
        y1: yLaneMid(coordinatorIdx),
        x2,
        y2: yLaneMid(workerIdx),
        msgId: pair.msgId,
      }
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)

  // Build msg_id → subtask map for retry-link rendering
  const msgIdToSubtask = new Map<string, TaskSubtask>(
    (tasks ?? [])
      .filter((s): s is TaskSubtask & { msg_id: string } => typeof s.msg_id === 'string')
      .map((s) => [s.msg_id, s])
  )

  // Retry links: pairs of (original block, retry block) on the same agent lane
  // taskById lets us look up the predecessor subtask by its id (s.retry_of)
  const taskById = new Map<string, TaskSubtask>((tasks ?? []).map((t) => [t.id, t]))
  const retryLinks = (tasks ?? [])
    .filter((s): s is TaskSubtask & { msg_id: string; retry_of: string } =>
      typeof s.msg_id === 'string' && typeof s.retry_of === 'string'
    )
    .flatMap((s) => {
      // Verify s itself is tracked in msgIdToSubtask (guards against stale references)
      if (!msgIdToSubtask.has(s.msg_id)) return []
      const originalSubtask = taskById.get(s.retry_of)
      if (!originalSubtask?.msg_id) return []
      const retryPair = pairs.find((p) => p.msgId === s.msg_id)
      const originalPair = pairs.find((p) => p.msgId === originalSubtask.msg_id)
      if (!retryPair || !originalPair) return []
      const agentIdx = agentOrder.indexOf(s.assignee)
      if (agentIdx === -1) return []
      return [{
        x1: txToX(originalPair.replyEvent.ts),
        x2: txToX(retryPair.sendOrReceiveEvent.ts),
        y: yLaneMid(agentIdx),
      }]
    })

  return (
    <div ref={containerRef} className="w-full overflow-x-auto" data-testid="coms-timeline">
      <svg
        role="img"
        aria-label="Agent communication timeline"
        width="100%"
        height={svgHeight}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        preserveAspectRatio="xMinYMid meet"
      >
        <defs>
          <pattern id="suspend-hatch" patternUnits="userSpaceOnUse" width="8" height="8">
            <line
              x1="0"
              y1="8"
              x2="8"
              y2="0"
              stroke="oklch(0.40 0.010 250)"
              strokeWidth="1.5"
              strokeOpacity="0.4"
            />
          </pattern>
        </defs>

        {/* Lane backgrounds + agent labels */}
        {agentOrder.map((agent, i) => (
          <g key={agent} data-agent={agent}>
            <rect
              x={0}
              y={yLaneTop(i)}
              width={svgWidth}
              height={ROW_HEIGHT}
              fill={
                i % 2 === 0
                  ? 'oklch(0.14 0.012 250 / 0.5)'
                  : 'oklch(0.12 0.012 250 / 0.3)'
              }
            />
            <text
              x={LABEL_WIDTH - 8}
              y={yLaneMid(i) + 4}
              textAnchor="end"
              fontSize={11}
              fill="oklch(0.65 0.15 250)"
              fontFamily="monospace"
            >
              {agent.length > 14 ? agent.slice(0, 13) + '…' : agent}
            </text>
          </g>
        ))}

        {/* Suspend bands */}
        {suspendBands.map((band, i) => {
          const x = LABEL_WIDTH + timeToX(band.suspendMs, scale)
          const bandH = agentOrder.length * ROW_HEIGHT
          const cx = x + band.bandWidthPx / 2
          const cy = PAD_TOP + bandH / 2
          return (
            <g key={i}>
              <rect
                data-kind="suspend-band"
                role="presentation"
                x={x}
                y={PAD_TOP}
                width={band.bandWidthPx}
                height={bandH}
                fill="url(#suspend-hatch)"
              />
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                fontSize={9}
                fill="oklch(0.50 0.010 250)"
                transform={`rotate(-90, ${cx}, ${cy})`}
              >
                suspended {formatSuspendDuration(band.resumeMs - band.suspendMs)}
              </text>
            </g>
          )
        })}

        {/* Message lines (send → receive diagonal, decorative) */}
        {messageLines.map((line, i) => (
          <line
            key={i}
            data-kind="message-line"
            role="presentation"
            x1={line.x1}
            y1={line.y1}
            x2={line.x2}
            y2={line.y2}
            stroke="oklch(0.65 0.10 250)"
            strokeWidth={1}
            strokeOpacity={0.4}
            strokeDasharray="4 2"
          />
        ))}

        {/* Activity blocks */}
        {pairs.map((pair, i) => {
          const workerIdx = agentOrder.indexOf(pair.agentName)
          if (workerIdx === -1) return null
          const x1 = txToX(pair.sendOrReceiveEvent.ts)
          const x2 = txToX(pair.replyEvent.ts)
          const blockWidth = Math.max(4, x2 - x1)
          const y = yLaneTop(workerIdx) + BLOCK_INSET
          const fill = getBlockFill(pair, msgIdToStep, stepStats)
          const isHighlighted = !!highlightedMsgId && pair.msgId === highlightedMsgId
          const ariaLabel = `Message from ${pair.agentName} at ${format(new Date(pair.replyEvent.ts), 'HH:mm:ss')}`
          return (
            <rect
              key={i}
              data-kind="block"
              data-msg-id={pair.msgId}
              data-highlighted={isHighlighted ? 'true' : undefined}
              role="button"
              tabIndex={0}
              aria-label={ariaLabel}
              x={x1}
              y={y}
              width={blockWidth}
              height={BLOCK_HEIGHT}
              rx={3}
              fill={fill}
              fillOpacity={isHighlighted ? 1 : 0.75}
              stroke={isHighlighted ? 'white' : 'none'}
              strokeWidth={2}
              onClick={() => onEventClick(pair.replyEvent)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onEventClick(pair.replyEvent)
                }
              }}
              style={{ cursor: 'pointer' }}
            />
          )
        })}

        {/* Retry links — dashed arcs connecting failed→retry blocks */}
        {retryLinks.map((link, i) => {
          const midX = (link.x1 + link.x2) / 2
          const arcY = link.y + 14 // arc below the lane midline
          return (
            <path
              key={`retry-link-${i}`}
              data-kind="retry-link"
              d={`M ${link.x1},${link.y} C ${midX},${arcY} ${midX},${arcY} ${link.x2},${link.y}`}
              stroke="oklch(0.65 0.15 50)"
              strokeWidth={1.5}
              strokeOpacity={0.7}
              strokeDasharray="3 2"
              fill="none"
              role="presentation"
            />
          )
        })}

        {/* Join markers */}
        {events
          .filter((e) => e.event === 'join')
          .map((e, i) => {
            const agentIdx = agentOrder.indexOf(e.from)
            if (agentIdx === -1) return null
            const cx = txToX(e.ts)
            const cy = yLaneMid(agentIdx)
            return (
              <circle
                key={i}
                data-kind="join"
                role="presentation"
                cx={cx}
                cy={cy}
                r={5}
                fill="oklch(0.58 0.010 250)"
                stroke="oklch(0.80 0.010 250)"
                strokeWidth={1}
                onClick={() => onEventClick(e)}
                style={{ cursor: 'pointer' }}
              />
            )
          })}

        {/* Time axis */}
        <g role="presentation">
          <line
            x1={LABEL_WIDTH}
            y1={PAD_TOP + agentCount * ROW_HEIGHT}
            x2={svgWidth - PAD_RIGHT}
            y2={PAD_TOP + agentCount * ROW_HEIGHT}
            stroke="oklch(0.30 0.010 250)"
            strokeWidth={1}
          />
        </g>
      </svg>
    </div>
  )
}
