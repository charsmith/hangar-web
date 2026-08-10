'use client'

import Link from 'next/link'
import { LiveRelativeTime } from '@/components/ui/LiveRelativeTime'
import { useRuns } from '@/lib/api'
import { LifecycleBadge, ResultBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { SkeletonRow } from '@/components/ui/SkeletonCard'
import { truncate, shortRunId, durationDescriptionId } from '@/lib/utils'
import { RunProgressBar } from '@/components/runs/RunProgressBar'

export function RecentRunsTable() {
  const { data, isLoading, error } = useRuns({ page: 1, page_size: 10 })

  if (error) {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6 text-sm text-[oklch(0.65_0.22_27)]">
        Failed to load recent runs.
      </div>
    )
  }

  return (
    <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[oklch(0.25_0.010_250)]">
            <th className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Charter
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Task
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Outcome
            </th>
            <th className="text-right px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Cost
            </th>
            <th className="text-right px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Duration
            </th>
            <th className="text-right px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
              Active
            </th>
          </tr>
        </thead>
        <tbody>
          {isLoading
            ? Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={6} className="p-0">
                    <SkeletonRow />
                  </td>
                </tr>
              ))
            : data?.items.map((run) => (
                <tr
                  key={`${run.charter}/${run.run_id}`}
                  className="border-b border-[oklch(0.18_0.010_250)] hover:bg-[oklch(0.15_0.010_250)] transition-colors"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/charters/${run.charter}`}
                      className="text-[oklch(0.65_0.20_250)] hover:underline font-mono text-xs"
                    >
                      {run.charter}
                    </Link>
                    <div className="text-[oklch(0.40_0.010_250)] font-mono text-xs mt-0.5">
                      {shortRunId(run.run_id)}
                    </div>
                    <Link
                      href={run.project == null ? '/runs?project=__none__' : `/runs?project=${encodeURIComponent(run.project)}`}
                      className="mt-1 inline-block text-[10px] text-[oklch(0.70_0.12_250)] hover:underline"
                    >
                      {run.project ?? 'Unassigned'}
                    </Link>
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <Link
                      href={`/runs/${run.charter}/${run.run_id}`}
                      className="text-[oklch(0.85_0.005_250)] hover:text-[oklch(0.95_0.005_250)] hover:underline"
                    >
                      {truncate(run.task, 80)}
                    </Link>
                    {run.taskProgress && (
                      <RunProgressBar
                        done={run.taskProgress.done}
                        total={run.taskProgress.total}
                        charter={run.charter}
                        isRunning={run.status === 'starting' || run.status === 'running'}
                        status={run.status}
                        runStarted={run.started}
                        tasks={run.taskProgress.subtasks}
                        runningStep={run.taskProgress.runningStep}
                        durationBreakdown={run.durationBreakdown}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <LifecycleBadge status={run.status} />
                      <ResultBadge result={run.result} />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {run.liveCost != null ? (
                      <CostDisplay cost={run.liveCost} live />
                    ) : run.cost != null ? (
                      <CostDisplay cost={run.cost} />
                    ) : (
                      <span className="text-[oklch(0.40_0.010_250)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <DurationDisplay
                      durationMs={run.durationMs}
                      breakdown={run.durationBreakdown}
                      descriptionId={durationDescriptionId(run.charter, run.run_id)}
                      estimateLabel={run.durationBreakdown?.wallClockQuality === 'heuristic' ? 'Snapshot estimate' : undefined}
                    />
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-[oklch(0.58_0.010_250)]">
                    <LiveRelativeTime ts={run.lastActivityAt} />
                    <div className="text-[oklch(0.35_0.010_250)] text-[10px] mt-0.5">
                      started <LiveRelativeTime ts={run.started} />
                    </div>
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
      {data?.items.length === 0 && (
        <div className="px-4 py-12 text-center text-[oklch(0.40_0.010_250)] text-sm">
          No runs yet.
        </div>
      )}
    </div>
  )
}
