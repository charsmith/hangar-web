'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Play, Pause, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react'
import { format } from 'date-fns'
import type { ComsEvent } from '@/lib/types/run'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'

// Expandable preview with reliable height-based toggle
const COLLAPSED_H = 72 // px ~4.5rem

function ExpandablePreview({
  content,
  expanded,
  onToggle,
}: {
  content: string
  expanded: boolean
  onToggle: () => void
}) {
  const innerRef = useRef<HTMLDivElement>(null)
  // Default true — show "Show more" immediately without any measurement.
  // After first expansion, ResizeObserver may set this false for short content.
  const [isTall, setIsTall] = useState(true)

  // Only attach ResizeObserver after the user first expands the row.
  useEffect(() => {
    if (!expanded) return
    const el = innerRef.current
    if (!el) return
    const measure = () => setIsTall(el.scrollHeight > COLLAPSED_H)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [expanded])

  return (
    <div className="mt-1.5">
      <div className="relative text-xs leading-relaxed bg-[oklch(0.15_0.010_250)] rounded-[var(--radius-md)] px-3 py-2 overflow-hidden">
        {expanded ? (
          <div ref={innerRef}>
            <MarkdownRenderer
              content={content}
              className="prose-p:text-[oklch(0.70_0.005_250)] prose-p:text-xs prose-p:my-0.5 prose-headings:text-xs prose-li:text-xs prose-li:my-0 prose-ul:my-0.5 prose-ol:my-0.5 prose-code:text-[10px]"
            />
          </div>
        ) : (
          <>
            <p className="line-clamp-3 text-[oklch(0.70_0.005_250)] whitespace-pre-wrap break-words">
              {content}
            </p>
            {isTall && (
              <div className="absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-[oklch(0.15_0.010_250)] to-transparent rounded-b-[var(--radius-md)] pointer-events-none" />
            )}
          </>
        )}
      </div>
      {isTall && (
        <button
          onClick={onToggle}
          className="mt-1 flex items-center gap-0.5 text-[10px] text-[oklch(0.45_0.010_250)] hover:text-[oklch(0.65_0.20_250)] transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3 h-3" /> Show less
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" /> Show more
            </>
          )}
        </button>
      )}
    </div>
  )
}

interface ComsPlayerProps {
  events: ComsEvent[]
}

// Only show meaningful events in the timeline (receive is a duplicate of send)
const VISIBLE_EVENTS = new Set(['join', 'send', 'reply', 'broadcast', 'leave'])

function eventColor(event: ComsEvent['event']) {
  switch (event) {
    case 'join':
      return 'text-[oklch(0.58_0.010_250)] bg-[oklch(0.18_0.010_250)]'
    case 'send':
      return 'text-[oklch(0.65_0.20_250)] bg-[oklch(0.65_0.20_250/0.10)]'
    case 'reply':
      return 'text-[oklch(0.72_0.17_150)] bg-[oklch(0.72_0.17_150/0.10)]'
    case 'broadcast':
      return 'text-[oklch(0.80_0.17_80)] bg-[oklch(0.80_0.17_80/0.10)]'
    case 'leave':
      return 'text-[oklch(0.40_0.010_250)] bg-[oklch(0.18_0.010_250)]'
    default:
      // suspend, resume, or any future event type
      return 'text-[oklch(0.58_0.010_250)] bg-[oklch(0.18_0.010_250)]'
  }
}

function eventLabel(event: ComsEvent['event']) {
  switch (event) {
    case 'join':
      return 'joined'
    case 'send':
      return 'sent'
    case 'reply':
      return 'replied'
    case 'broadcast':
      return 'broadcast'
    case 'leave':
      return 'left'
    default:
      return event
  }
}

function AgentPill({ name, dim }: { name: string; dim?: boolean }) {
  return (
    <span
      className={`font-mono text-xs px-1.5 py-0.5 rounded bg-[oklch(0.20_0.010_250)] ${dim ? 'text-[oklch(0.45_0.010_250)]' : 'text-[oklch(0.75_0.15_250)]'}`}
    >
      {name}
    </span>
  )
}

const ComsEventRow = React.memo(function ComsEventRow({
  event,
  elapsed,
  isNew,
}: {
  event: ComsEvent
  elapsed: string
  isNew: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const content = event.body ?? event.preview
  const hasPreview = !!content

  return (
    <div className={`flex gap-3 transition-opacity duration-300 ${isNew ? 'animate-fade-in' : ''}`}>
      {/* Timeline dot */}
      <div className="flex flex-col items-center pt-1.5 shrink-0">
        <div
          className={`w-2 h-2 rounded-full ${
            event.event === 'join' || event.event === 'leave'
              ? 'bg-[oklch(0.35_0.010_250)]'
              : event.event === 'reply'
                ? 'bg-[oklch(0.72_0.17_150)]'
                : event.event === 'send'
                  ? 'bg-[oklch(0.65_0.20_250)]'
                  : 'bg-[oklch(0.80_0.17_80)]'
          }`}
        />
        <div className="w-px flex-1 bg-[oklch(0.22_0.010_250)] mt-1" />
      </div>

      {/* Content */}
      <div className="flex-1 pb-4 min-w-0">
        {/* Header row */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] text-[oklch(0.40_0.010_250)] tabular-nums shrink-0">
            {elapsed}
          </span>
          <AgentPill name={event.from} />
          {event.event === 'send' || event.event === 'reply' || event.event === 'broadcast' ? (
            <>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${eventColor(event.event)}`}
              >
                {eventLabel(event.event)}
              </span>
              {event.to && (
                <>
                  <span className="text-[oklch(0.35_0.010_250)] text-xs">→</span>
                  <AgentPill name={event.to} />
                </>
              )}
            </>
          ) : (
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${eventColor(event.event)}`}>
              {eventLabel(event.event)}
            </span>
          )}
          {event.msg_id && (
            <span className="text-[9px] font-mono text-[oklch(0.30_0.010_250)] ml-auto shrink-0">
              {event.msg_id.slice(-8)}
            </span>
          )}
        </div>

        {/* Preview */}
        {hasPreview && (
          <ExpandablePreview
            content={content!}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
          />
        )}
        {event.error && (
          <div className="mt-1 text-xs text-[oklch(0.65_0.22_27)]">Error: {event.error}</div>
        )}
      </div>
    </div>
  )
})

export function ComsPlayer({ events }: ComsPlayerProps) {
  const visible = events.filter((e) => VISIBLE_EVENTS.has(e.event))
  const [revealed, setRevealed] = useState(visible.length) // start fully revealed
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(8)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const startTime = visible[0] ? new Date(visible[0].ts).getTime() : 0

  // Auto-advance revealed when new events arrive from polling (live runs)
  const prevVisibleLengthRef = useRef(visible.length)
  useEffect(() => {
    const prev = prevVisibleLengthRef.current
    const curr = visible.length
    if (curr > prev) {
      prevVisibleLengthRef.current = curr
      // Only auto-advance if not mid-replay and we were already caught up
      if (!playing && revealed >= prev) {
        setRevealed(curr)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.length])

  // Recursive timer scheduling intentionally calls the stable callback from its own timeout.
  const scheduleNext = useCallback(
    (currentIdx: number) => {
      if (currentIdx >= visible.length - 1) {
        setPlaying(false)
        return
      }
      const curr = new Date(visible[currentIdx].ts).getTime()
      const next = new Date(visible[currentIdx + 1].ts).getTime()
      const realGap = next - curr
      const scaledGap = Math.min(realGap / speed, 3000) // cap at 3s
      timerRef.current = setTimeout(() => {
        setRevealed((r) => {
          const newR = r + 1
          scheduleNext(newR - 1)
          return newR
        })
      }, scaledGap)
    },
    [visible, speed]
  )

  useEffect(() => {
    if (playing && revealed < visible.length) {
      scheduleNext(revealed - 1)
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [playing, revealed, visible.length, scheduleNext])

  // Auto-scroll to bottom as events reveal
  useEffect(() => {
    if (playing) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [revealed, playing])

  const handlePlay = () => {
    if (revealed >= visible.length) {
      // Reset and play from start
      setRevealed(1)
      setPlaying(true)
    } else {
      setPlaying(true)
    }
  }

  const handleReset = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setPlaying(false)
    setRevealed(visible.length)
  }

  if (visible.length === 0) {
    return (
      <div className="text-sm text-[oklch(0.40_0.010_250)] py-4">
        No communication events found.
      </div>
    )
  }

  const formatElapsed = (ts: string) => {
    const ms = new Date(ts).getTime() - startTime
    const s = Math.floor(ms / 1000)
    const m = Math.floor(s / 60)
    if (m === 0) return `+${s}s`
    return `+${m}m${s % 60 > 0 ? `${s % 60}s` : ''}`
  }

  const revealedEvents = visible.slice(0, revealed)
  const lastEvent = visible[revealed - 1]

  return (
    <div className="space-y-3">
      {/* Controls */}
      <div className="flex items-center gap-3">
        <button
          onClick={
            playing
              ? () => {
                  setPlaying(false)
                  if (timerRef.current) clearTimeout(timerRef.current)
                }
              : handlePlay
          }
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] text-sm bg-[oklch(0.65_0.20_250)] text-white hover:bg-[oklch(0.60_0.20_250)] transition-colors"
        >
          {playing ? (
            <>
              <Pause className="w-3.5 h-3.5" /> Pause
            </>
          ) : revealed < visible.length ? (
            <>
              <Play className="w-3.5 h-3.5" /> Resume
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" /> Replay
            </>
          )}
        </button>
        <button
          onClick={handleReset}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] text-sm border border-[oklch(0.25_0.010_250)] text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.95_0.005_250)] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Show all
        </button>

        {/* Speed */}
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-xs text-[oklch(0.40_0.010_250)]">Speed</span>
          {[2, 4, 8, 16].map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`px-2 py-1 rounded text-xs transition-colors ${speed === s ? 'bg-[oklch(0.25_0.010_250)] text-[oklch(0.95_0.005_250)]' : 'text-[oklch(0.45_0.010_250)] hover:text-[oklch(0.80_0.005_250)]'}`}
            >
              {s}×
            </button>
          ))}
        </div>

        {/* Progress */}
        <span className="text-xs text-[oklch(0.40_0.010_250)] tabular-nums">
          {revealed}/{visible.length}
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-0.5 bg-[oklch(0.20_0.010_250)] rounded-full overflow-hidden">
        <div
          className="h-full bg-[oklch(0.65_0.20_250)] transition-all duration-300"
          style={{ width: `${(revealed / visible.length) * 100}%` }}
        />
      </div>

      {/* Timeline */}
      <div className="space-y-0 max-h-[600px] overflow-y-auto pr-2">
        {revealedEvents.map((event, i) => (
          <ComsEventRow
            key={`${event.ts}-${i}`}
            event={event}
            elapsed={formatElapsed(event.ts)}
            isNew={i === revealed - 1 && playing}
          />
        ))}
        {revealed < visible.length && (
          <div className="text-xs text-[oklch(0.35_0.010_250)] italic pl-5">
            {visible.length - revealed} more events…
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Footer timestamp */}
      {lastEvent && (
        <div className="text-[10px] text-[oklch(0.35_0.010_250)] text-right">
          Last event: {format(new Date(lastEvent.ts), 'PPp')}
        </div>
      )}
    </div>
  )
}
