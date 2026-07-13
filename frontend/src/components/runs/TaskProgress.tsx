'use client'

import { useState, useEffect } from 'react'
import { computeETA } from '@/lib/utils/etaCalc'
import type { TaskSubtask, StepStats } from '@/lib/types/task'

export interface TaskProgressProps {
  tasks: TaskSubtask[]
  stepStats: StepStats
  /** ISO string of run start — used as base for live elapsed display */
  runStarted: string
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

// ── Retry-chain helpers ───────────────────────────────────────────────────────────────

function buildRetryChains(subtasks: TaskSubtask[]): Map<string, TaskSubtask[]> {
  const byId = new Map<string, TaskSubtask>(subtasks.map((s) => [s.id, s]))

  function getRootId(id: string, visited = new Set<string>()): string {
    if (visited.has(id)) return id // cycle guard
    visited.add(id)
    const s = byId.get(id)
    if (!s || !s.retry_of) return id
    return getRootId(s.retry_of, visited)
  }

  const chains = new Map<string, TaskSubtask[]>()
  const rootOrder: string[] = []

  for (const s of subtasks) {
    const rootId = getRootId(s.id)
    if (!chains.has(rootId)) {
      chains.set(rootId, [])
      rootOrder.push(rootId)
    }
    chains.get(rootId)!.push(s)
  }

  // Return in insertion order (Map preserves insertion order in JS)
  return chains
}

function logicalStatus(chain: TaskSubtask[]): TaskSubtask['status'] {
  if (chain.some((s) => s.status === 'done')) return 'done'
  if (chain.some((s) => s.status === 'skipped')) return 'skipped'
  if (chain[chain.length - 1]?.status === 'running') return 'running'
  if (chain.every((s) => s.status === 'failed')) return 'failed'
  return 'pending'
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

export function TaskProgress({ tasks, stepStats }: TaskProgressProps) {
  const subtasks = tasks
  const chains = buildRetryChains(subtasks)
  const totalLogical = chains.size
  const doneLogical = [...chains.values()].filter((c) => logicalStatus(c) === 'done').length
  const pct = totalLogical > 0 ? (doneLogical / totalLogical) * 100 : 0

  const eta = computeETA({ subtasks, stepStats })

  return (
    <div className="space-y-4">
      {/* Overall progress bar */}
      <div>
        <div className="flex justify-between text-xs text-[oklch(0.58_0.010_250)] mb-1">
          <span>
            {doneLogical} / {totalLogical} steps complete
          </span>
          <span>{Math.round(pct)}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall task progress"
          className="h-2 bg-[oklch(0.20_0.010_250)] rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-[oklch(0.65_0.20_250)] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Step list */}
      <ul className="space-y-2">
        {[...chains.values()].flatMap((chain) =>
          chain.map((subtask) => {
            const isRetry = Boolean(subtask.retry_of)
            const stat = stepStats[subtask.step]
            let durationMs: number | null = null
            let isSlow = false
            if (subtask.status === 'done' && subtask.started_at && subtask.completed_at) {
              durationMs = Date.parse(subtask.completed_at) - Date.parse(subtask.started_at)
              if (stat && durationMs > stat.medianMs * 1.5) isSlow = true
            }

            return (
              <li
                key={subtask.id}
                className={`flex items-center gap-3 p-2 rounded-[var(--radius-md)] bg-[oklch(0.15_0.012_250)] ${
                  isRetry ? 'pl-6 border-l-2 border-[oklch(0.70_0.15_50/0.4)]' : ''
                }`}
              >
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
                {subtask.status === 'running' && subtask.started_at && (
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
                ~{Math.ceil(eta.remainingMs / 60_000)}m remaining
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
