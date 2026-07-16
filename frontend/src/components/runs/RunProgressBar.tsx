'use client'

import React, { useState, useEffect } from 'react'
import { useCharterStepStats } from '@/lib/api'
import { estimateRemainingMs } from '@/lib/utils/etaCalc'
import { computeInterpolatedPercent, getPredictedMs } from '@/lib/utils/interpolatedProgress'

export interface RunProgressBarProps {
  done: number
  total: number
  /** External ETA override — used in tests and when the caller pre-computes it */
  eta?: { remainingMs: number }
  /** Charter name — when provided with isRunning=true, step stats are fetched internally */
  charter?: string
  /** Whether the run is currently running — gates internal step stats fetch */
  isRunning?: boolean
  /** Optional: running step data for within-step interpolation */
  runningStep?: { step: string; startedAt: string }
}

export function RunProgressBar({
  done,
  total,
  eta,
  charter,
  isRunning,
  runningStep,
}: RunProgressBarProps): React.ReactElement | null {
  // Internal step stats: only fetch when running and charter is provided
  const { data: internalCharterStats } = useCharterStepStats(
    isRunning && charter ? charter : ''
  )
  const internalStepStats = internalCharterStats?.stepStats

  // Use primitive values as deps to avoid object-reference churn
  const runningStepName = runningStep?.step
  const runningStepStartedAt = runningStep?.startedAt

  // Compute startedAtMs and predictedMs in the render body
  // (needed both for the effect and for displayPct derivation)
  const startedAtMs = (() => {
    if (!runningStepStartedAt) return null
    const ms = Date.parse(runningStepStartedAt)
    return isNaN(ms) ? null : ms
  })()

  const predictedMs =
    runningStepName && startedAtMs !== null && internalStepStats
      ? getPredictedMs(runningStepName, internalStepStats ?? {})
      : null

  // State: only stores elapsed ms — updated exclusively inside the interval callback
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)

  // Effect: sets up the interval only when all ingredients are available.
  // Never calls setState directly — all setState goes through the tick callback.
  useEffect(() => {
    if (!isRunning || startedAtMs === null || predictedMs === null || total === 0) return

    const tick = () => setElapsedMs(Date.now() - startedAtMs)
    tick() // seed the first value immediately (via the callback — not a direct setState call)
    const id = setInterval(tick, 1_000)
    return () => clearInterval(id)
  }, [isRunning, startedAtMs, predictedMs, total])

  // Early return for empty total (hooks must be called before this)
  if (total === 0) return null

  // Derive display percentage — pure computation, no extra state
  const staticPct = Math.round((done / total) * 100)
  const displayPct =
    isRunning && startedAtMs !== null && predictedMs !== null && elapsedMs !== null
      ? computeInterpolatedPercent((done / total) * 100, 100 / total, elapsedMs, predictedMs)
      : staticPct

  // Determine effective ETA: external prop takes precedence; fall back to internal computation
  const effectiveEta: { remainingMs: number } | undefined =
    eta ??
    (internalCharterStats && isRunning
      ? (() => {
          const ms = estimateRemainingMs(done, total, internalStepStats ?? {})
          return ms != null ? { remainingMs: ms } : undefined
        })()
      : undefined)

  const etaMinutes =
    effectiveEta && effectiveEta.remainingMs > 0
      ? Math.ceil(effectiveEta.remainingMs / 60_000)
      : 0

  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      {/* Progress bar */}
      <div
        role="progressbar"
        aria-valuenow={displayPct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 w-full rounded-full bg-slate-700/60 overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-blue-500"
          style={{ width: `${Math.round(displayPct)}%`, transition: 'width 1s linear' }}
        />
      </div>
      {/* Labels */}
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <span>
          {done} / {total} steps
        </span>
        {etaMinutes > 0 && (
          <span className="text-blue-400 animate-pulse">~{etaMinutes}m remaining</span>
        )}
      </div>
    </div>
  )
}
