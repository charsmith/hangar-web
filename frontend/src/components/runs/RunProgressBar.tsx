'use client'

import React from 'react'
import { useCharterStepStats } from '@/lib/api'
import { estimateRemainingMs } from '@/lib/utils/etaCalc'

export interface RunProgressBarProps {
  done: number
  total: number
  /** External ETA override — used in tests and when the caller pre-computes it */
  eta?: { remainingMs: number }
  /** Charter name — when provided with isRunning=true, step stats are fetched internally */
  charter?: string
  /** Whether the run is currently running — gates internal step stats fetch */
  isRunning?: boolean
}

export function RunProgressBar({
  done,
  total,
  eta,
  charter,
  isRunning,
}: RunProgressBarProps): React.ReactElement | null {
  // Internal step stats: only fetch when running and charter is provided
  const { data: internalStepStats } = useCharterStepStats(
    isRunning && charter ? charter : ''
  )

  if (total === 0) return null
  const pct = Math.round((done / total) * 100)

  // Determine effective ETA: external prop takes precedence; fall back to internal computation
  const effectiveEta: { remainingMs: number } | undefined =
    eta ??
    (internalStepStats && isRunning
      ? (() => {
          const ms = estimateRemainingMs(done, total, internalStepStats)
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
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 w-full rounded-full bg-slate-700/60 overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-blue-500"
          style={{ width: `${pct}%` }}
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
