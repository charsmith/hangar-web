'use client'

import { useState, useEffect } from 'react'
import { computeETA } from '@/lib/utils/etaCalc'
import { buildRetryChains, logicalStatus } from '@/lib/utils/retryChains'
import { computeInterpolatedPercent, getPredictedMs } from '@/lib/utils/interpolatedProgress'
import type { TaskSubtask, StepStats, AssigneeStats } from '@/lib/types/task'
import type { DisplayStatus, RunDurationBreakdown } from '@/lib/types/run'
import { normalizeStepLabel } from '@/lib/utils/normalizeStepLabel'
import { isValidTimestamp } from '@/lib/utils/runTiming'

export interface TaskProgressProps {
  tasks: TaskSubtask[]
  stepStats: StepStats
  assigneeStats?: AssigneeStats
  /** ISO string of run start — used as base for live elapsed display */
  runStarted: string
  /** Median total run duration for this charter — used as fallback ETA before any steps complete */
  runMedianMs?: number | null
  /** Whether the owning run is currently eligible for live ETA/progress behavior. */
  showLiveEta?: boolean
  durationBreakdown?: RunDurationBreakdown
  status?: DisplayStatus
}

function computeElapsed(startedAt: string): string {
  const ms = Date.now() - Date.parse(startedAt)
  if (ms <= 0) return '0s'
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`
}

function ElapsedDisplay({ startedAt }: { startedAt: string }) {
  const [elapsed, setElapsed] = useState(() => computeElapsed(startedAt))
  useEffect(() => {
    const interval = setInterval(() => setElapsed(computeElapsed(startedAt)), 1000)
    return () => clearInterval(interval)
  }, [startedAt])
  return <span className="tabular-nums text-xs text-[oklch(0.58_0.010_250)]">{elapsed}</span>
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'pending':
      return 'bg-slate-800/60 text-slate-400'
    case 'running':
      return 'bg-blue-500/20 text-blue-400 animate-pulse'
    case 'done':
      return 'bg-green-500/20 text-green-400'
    case 'failed':
      return 'bg-red-500/20 text-red-400'
    case 'skipped':
      return 'bg-slate-800/60 text-slate-400 opacity-60'
    default:
      return 'bg-slate-800/60 text-slate-400'
  }
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  if (m > 0) {
    const sec = s % 60
    return `${m}m ${sec < 10 ? '0' : ''}${sec}s`
  }
  return `${s}s`
}

export function TaskProgress({ tasks, stepStats, assigneeStats, runStarted, runMedianMs, showLiveEta = true, durationBreakdown, status }: TaskProgressProps) {
  const liveStatus = status === undefined || status === 'starting' || status === 'running'
  const liveEnabled = showLiveEta && liveStatus && isValidTimestamp(runStarted)
  const subtasks = [...tasks].sort((a, b) =>
    a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' })
  )
  const chains = buildRetryChains(subtasks)
  const totalLogical = chains.length
  const doneLogical = chains.filter((c) => logicalStatus(c) === 'done').length
  const staticPct = totalLogical > 0 ? (doneLogical / totalLogical) * 100 : 0

  const eta = liveEnabled
    ? computeETA({ subtasks, stepStats, assigneeStats, runMedianMs, runStarted, durationBreakdown })
    : { medianTotalMs: 0, paceMultiplier: 1, remainingMs: 0, hasData: false }

  // Derive the currently-running subtask from chains
  const runningChain = chains.find((c) => logicalStatus(c) === 'running')
  const runningSubtask = runningChain
    ? [...runningChain].reverse().find((s) => s.status === 'running')
    : undefined

  // Compute startedAtMs and predictedMs in the render body so they're available
  // both for the effect deps and for deriving displayPct without synchronous setState.
  const startedAtMs = (() => {
    if (!liveEnabled || !runningSubtask?.started_at || !isValidTimestamp(runningSubtask.started_at)) return null
    const ms = Date.parse(runningSubtask.started_at)
    return Number.isFinite(ms) ? ms : null
  })()

  const predictedMs =
    runningSubtask?.step && startedAtMs !== null
      ? getPredictedMs(runningSubtask.step, stepStats)
      : null

  // State: only the elapsed ms — updated exclusively inside the interval callback.
  // Never called synchronously inside the effect body.
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)

  useEffect(() => {
    if (!liveEnabled || startedAtMs === null || predictedMs === null || totalLogical === 0) return

    const tick = () => setElapsedMs(Date.now() - startedAtMs)
    tick() // seed immediately (called through the callback — not a direct setState)
    const id = setInterval(tick, 1_000)
    return () => clearInterval(id)
  }, [liveEnabled, startedAtMs, predictedMs, totalLogical])

  // Derive displayPct — pure computation, no extra state
  const displayPct =
    startedAtMs !== null && predictedMs !== null && elapsedMs !== null && totalLogical > 0
      ? computeInterpolatedPercent(staticPct, 100 / totalLogical, elapsedMs, predictedMs)
      : staticPct

  return (
    <div className="space-y-4">
      {/* Overall progress bar */}
      <div>
        <div className="flex justify-between text-xs text-[oklch(0.58_0.010_250)] mb-1">
          <span>
            {doneLogical} / {totalLogical} steps complete
          </span>
          <span>{Math.round(displayPct)}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={Math.round(displayPct)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall task progress"
          className="h-2 bg-[oklch(0.20_0.010_250)] rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-[oklch(0.65_0.20_250)]"
            style={{ width: `${displayPct}%`, transition: 'width 1s linear' }}
          />
        </div>
      </div>

      {/* Step list */}
      <ul className="space-y-2">
        {chains.flatMap((chain) =>
          chain.map((subtask) => {
            const isRetry = Boolean(subtask.retry_of)
            const stat = stepStats[normalizeStepLabel(subtask.step)]
            let durationMs: number | null = null
            let isSlow = false
            if ((subtask.status === 'done' || !liveEnabled) && subtask.started_at && subtask.completed_at) {
              durationMs = Date.parse(subtask.completed_at) - Date.parse(subtask.started_at)
              if (!isValidTimestamp(subtask.started_at) || !isValidTimestamp(subtask.completed_at) || !Number.isFinite(durationMs) || durationMs < 0) {
                durationMs = null
              } else if (stat && durationMs > stat.medianMs * 1.5) isSlow = true
            }

            return (
              <li
                key={subtask.id}
                className={`relative flex items-center gap-3 p-2 rounded-[var(--radius-md)] bg-[oklch(0.15_0.012_250)] overflow-hidden ${
                  isRetry ? 'pl-6 border-l-2 border-[oklch(0.70_0.15_50/0.4)]' : ''
                }`}
              >
                {/* Pulsing fill for running step row */}
                {liveEnabled && subtask.status === 'running' && subtask.started_at && (() => {
                  const startMs = Date.parse(subtask.started_at)
                  if (isNaN(startMs)) return null
                  const pMs = getPredictedMs(subtask.step, stepStats, assigneeStats, subtask.assignee)
                  if (pMs === null) return null
                  const ratio = durationBreakdown && typeof durationBreakdown.wallClockMs === 'number' && typeof durationBreakdown.processingMs === 'number' && Number.isFinite(durationBreakdown.wallClockMs) && Number.isFinite(durationBreakdown.processingMs) && durationBreakdown.wallClockMs > 0 && durationBreakdown.processingMs >= 0 && durationBreakdown.processingMs <= durationBreakdown.wallClockMs ? durationBreakdown.processingMs / durationBreakdown.wallClockMs : undefined
                  const elapsed = Date.now() - startMs
                  const fraction = Math.min(Math.max(0, elapsed * (ratio ?? 1)) / pMs, 0.99)
                  return (
                    <div
                      className="absolute inset-0 bg-blue-500/10 pointer-events-none"
                      style={{ width: `${fraction * 100}%`, transition: 'width 1s linear' }}
                    />
                  )
                })()}

                {/* Step + assignee */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isRetry && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[oklch(0.80_0.17_80/0.15)] text-[oklch(0.75_0.17_80)] font-medium">
                        ↩ retry
                      </span>
                    )}
                    <span className="text-xs font-medium text-[oklch(0.80_0.010_250)] truncate">
                      {subtask.step}
                    </span>
                  </div>
                  <div className="text-[10px] text-[oklch(0.45_0.010_250)] font-mono">
                    {subtask.assignee}
                  </div>
                </div>

                {/* Duration or live timer */}
                {durationMs !== null && (
                  <span className="text-xs text-[oklch(0.58_0.010_250)] tabular-nums">
                    {formatDuration(durationMs)}
                  </span>
                )}
                {liveEnabled && subtask.status === 'running' && subtask.started_at && isValidTimestamp(subtask.started_at) && (
                  <ElapsedDisplay startedAt={subtask.started_at} />
                )}

                {/* Slow badge */}
                {isSlow && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[oklch(0.80_0.17_80/0.20)] text-[oklch(0.80_0.17_80)]">
                    slow
                  </span>
                )}

                {/* Status badge */}
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${statusBadgeClass(subtask.status)}`}
                >
                  {subtask.status}
                </span>
              </li>
            )
          })
        )}
      </ul>

      {/* ETA section */}
      {eta.hasData && (
        <div className="text-xs text-[oklch(0.58_0.010_250)] border-t border-[oklch(0.20_0.010_250)] pt-3">
          {eta.remainingMs > 0 ? (
            <>
              <span className="text-[oklch(0.80_0.010_250)]">
                ~{Math.ceil(eta.remainingMs / 60_000)}m active remaining
              </span>{' '}
              <span>(pace: {eta.paceMultiplier.toFixed(1)}×)</span>
            </>
          ) : (
            <span className="text-[oklch(0.72_0.17_150)]">All steps complete</span>
          )}
        </div>
      )}
    </div>
  )
}
