'use client'

import React, { useState, useEffect } from 'react'
import { useCharterStepStats } from '@/lib/api'
import { computeETA } from '@/lib/utils/etaCalc'
import { computeInterpolatedPercent, getPredictedMs } from '@/lib/utils/interpolatedProgress'
import { isValidTimestamp } from '@/lib/utils/runTiming'
import type { TaskSubtask, StepStats, AssigneeStats } from '@/lib/types/task'
import type { DisplayStatus, RunDurationBreakdown } from '@/lib/types/run'

export interface RunProgressBarProps {
  done: number
  total: number
  eta?: { remainingMs: number }
  charter?: string
  isRunning?: boolean
  runningStep?: { step: string; startedAt: string }
  tasks?: TaskSubtask[]
  runStarted?: string
  status?: DisplayStatus
  stepStats?: StepStats
  assigneeStats?: AssigneeStats
  durationBreakdown?: RunDurationBreakdown
}

export function RunProgressBar({ done, total, eta, charter, isRunning, runningStep, tasks, runStarted, status, stepStats, assigneeStats, durationBreakdown }: RunProgressBarProps): React.ReactElement | null {
  const { data: internalCharterStats } = useCharterStepStats(isRunning && charter ? charter : '')
  const internalStats = internalCharterStats?.stepStats
  const effectiveStats = stepStats ?? internalStats ?? {}
  const liveStatus = status === undefined || status === 'starting' || status === 'running'
  const live = Boolean(isRunning && liveStatus && (!runStarted || isValidTimestamp(runStarted)) && !status?.includes('completed'))
  const hasComposition = Array.isArray(tasks) && tasks.length > 0
  const etaResult = live && hasComposition
    ? computeETA({ subtasks: tasks, stepStats: effectiveStats, assigneeStats, runStarted, durationBreakdown })
    : undefined
  const runningStepName = runningStep?.step
  const startedAtMs = runningStep?.startedAt && isValidTimestamp(runningStep.startedAt) ? Date.parse(runningStep.startedAt) : null
  const predictedMs = runningStepName && startedAtMs !== null ? getPredictedMs(runningStepName, effectiveStats, assigneeStats) : null
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)
  useEffect(() => {
    if (!live || startedAtMs === null || predictedMs === null || total === 0) return
    const tick = () => setElapsedMs(Math.max(0, Date.now() - startedAtMs))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [live, startedAtMs, predictedMs, total])
  if (total === 0) return null
  const staticPct = Math.round((done / total) * 100)
  const ratio = durationBreakdown && typeof durationBreakdown.wallClockMs === 'number' && typeof durationBreakdown.processingMs === 'number' && Number.isFinite(durationBreakdown.wallClockMs) && Number.isFinite(durationBreakdown.processingMs) && durationBreakdown.wallClockMs > 0 && durationBreakdown.processingMs >= 0 && durationBreakdown.processingMs <= durationBreakdown.wallClockMs ? durationBreakdown.processingMs / durationBreakdown.wallClockMs : undefined
  const displayPct = live && startedAtMs !== null && predictedMs !== null && elapsedMs !== null
    ? computeInterpolatedPercent((done / total) * 100, 100 / total, elapsedMs, predictedMs, { activeRatio: ratio })
    : staticPct
  const effectiveEta = etaResult?.hasData ? etaResult : (!hasComposition && eta)
  const etaMinutes = effectiveEta && effectiveEta.remainingMs > 0 ? Math.ceil(effectiveEta.remainingMs / 60_000) : 0
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <div role="progressbar" aria-valuenow={displayPct} aria-valuemin={0} aria-valuemax={100} className="h-1 w-full rounded-full bg-slate-700/60 overflow-hidden">
        <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.round(displayPct)}%`, transition: 'width 1s linear' }} />
      </div>
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <span>{done} / {total} steps</span>
        {etaMinutes > 0 && <span className="text-blue-400 animate-pulse">~{etaMinutes}m {hasComposition ? 'active ' : ''}remaining</span>}
      </div>
    </div>
  )
}
