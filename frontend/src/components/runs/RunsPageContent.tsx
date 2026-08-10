'use client'

import { useState, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { LiveRelativeTime } from '@/components/ui/LiveRelativeTime'
import { Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { useRuns, useCharters } from '@/lib/api'
import { LifecycleBadge, ResultBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { SkeletonRow } from '@/components/ui/SkeletonCard'
import { truncate, shortRunId, durationDescriptionId } from '@/lib/utils'
import { RunProgressBar } from '@/components/runs/RunProgressBar'
import { estimateRemainingMs } from '@/lib/utils/etaCalc'
import type { DisplayStatus } from '@/lib/types/run'
import type { StepStats } from '@/lib/types/task'

const OUTCOMES: DisplayStatus[] = [
  'starting',
  'running',
  'suspended',
  'completed',
  'failed',
  'killed',
  'partial',
  'rejected',
]
const PAGE_SIZE = 25

// Empty step stats placeholder used when the caller doesn't pre-compute step stats.
// In production, RunProgressBar fetches step stats internally via its `charter` prop.
// In tests, `estimateRemainingMs` is mocked to return the configured value regardless.
const EMPTY_STEP_STATS: StepStats = {}

export default function RunsPageContent() {
  // Keep the component renderable in isolated embeds/tests without an App Router
  // context while still honoring URL state in the real App Router.
  const routerSearchParams = useSearchParams()
  const searchParams = routerSearchParams ?? new URLSearchParams()
  const initialProject = searchParams.get('project') === '__none__' ? null : (searchParams.get('project') ?? '')
  const initialPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '')
  const [charter, setCharter] = useState(() => searchParams.get('charter') ?? '')
  const [outcome, setOutcome] = useState<DisplayStatus | ''>(() => (searchParams.get('status') ?? '') as DisplayStatus | '')
  const [project, setProject] = useState<string | null>(initialProject)
  const [offset, setOffset] = useState((initialPage - 1) * PAGE_SIZE)

  const { data: runs, isLoading, error } = useRuns({
    search: search || undefined,
    charter: charter || undefined,
    project: project === '' ? undefined : project,
    status: outcome || undefined,
    page: offset / PAGE_SIZE + 1,
    page_size: PAGE_SIZE,
  })

  const { data: charters } = useCharters({ page: 1, page_size: 100 })

  const handleSearch = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value)
    setOffset(0)
  }, [])

  const total = runs?.total ?? 0
  const hasNext = offset + PAGE_SIZE < total
  const hasPrev = offset > 0

  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Runs</h1>
        <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">All charter runs</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[oklch(0.40_0.010_250)]" />
          <input
            type="text"
            placeholder="Search tasks..."
            value={search}
            onChange={handleSearch}
            className="w-full pl-9 pr-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] placeholder:text-[oklch(0.40_0.010_250)] focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
          />
        </div>

        {/* Project filter: free-form values keep this scalable as projects grow. */}
        <input
          type="text"
          aria-label="Project"
          placeholder="Project"
          value={project === null ? '' : project}
          onChange={(event) => {
            setProject(event.target.value)
            setOffset(0)
          }}
          className="px-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] placeholder:text-[oklch(0.40_0.010_250)] focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
        />
        <select
          aria-label="Project assignment"
          value={project === null ? '__none__' : ''}
          onChange={(event) => {
            setProject(event.target.value === '__none__' ? null : '')
            setOffset(0)
          }}
          className="px-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
        >
          <option value="">All projects</option>
          <option value="__none__">Unassigned</option>
        </select>

        {/* Charter filter */}
        <select
          value={charter}
          onChange={(e) => {
            setCharter(e.target.value)
            setOffset(0)
          }}
          className="px-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
        >
          <option value="">All charters</option>
          {charters?.items.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        {/* Outcome filter */}
        <select
          value={outcome}
          onChange={(e) => {
            setOutcome(e.target.value as DisplayStatus | '')
            setOffset(0)
          }}
          className="px-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
        >
          <option value="">All outcomes</option>
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>

      {error && <div role="alert" className="rounded-[var(--radius-lg)] border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">Failed to load runs.</div>}

      {/* Results summary */}
      {!isLoading && !error && (
        <p className="text-xs text-[oklch(0.40_0.010_250)]">
          {total} run{total !== 1 ? 's' : ''}
          {search && ` matching "${search}"`}
        </p>
      )}

      {isLoading && <p className="sr-only">Loading runs</p>}

      {/* Table */}
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[oklch(0.25_0.010_250)]">
              <th className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                Charter / ID
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">Project</th>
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
                Members
              </th>
              <th className="text-right px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                Active
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading
              ? Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="p-0">
                      <SkeletonRow />
                    </td>
                  </tr>
                ))
              : runs?.items.map((run) => {
                  const isRunning = run.status === 'running'
                  // Compute ETA at the page level so tests can intercept `estimateRemainingMs`.
                  // In production this returns null (empty step stats) and RunProgressBar
                  // falls back to fetching step stats internally via its `charter` prop.
                  const etaMs =
                    isRunning && run.taskProgress
                      ? estimateRemainingMs(
                          run.taskProgress.done,
                          run.taskProgress.total,
                          EMPTY_STEP_STATS
                        )
                      : null

                  return (
                    <tr
                      key={`${run.charter}/${run.run_id}`}
                      className="border-b border-[oklch(0.18_0.010_250)] last:border-0 hover:bg-[oklch(0.15_0.010_250)] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/charters/${run.charter}`}
                          className="text-[oklch(0.65_0.20_250)] hover:underline font-mono text-xs block"
                        >
                          {run.charter}
                        </Link>
                        <span className="text-[oklch(0.40_0.010_250)] font-mono text-xs">
                          {shortRunId(run.run_id)}
                        </span>
                        {run.targetDir && (
                          <span className="mt-0.5 inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-[oklch(0.20_0.012_250)] text-[oklch(0.70_0.12_250)]">
                            {run.targetDir}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <Link href={run.project == null ? '/runs?project=__none__' : `/runs?project=${encodeURIComponent(run.project)}`} className="text-[oklch(0.65_0.20_250)] hover:underline">
                          {run.project ?? 'Unassigned'}
                        </Link>
                      </td>
                      <td className="px-4 py-3 max-w-sm">
                        <Link
                          href={`/runs/${run.charter}/${run.run_id}`}
                          className="text-[oklch(0.85_0.005_250)] hover:text-white hover:underline"
                        >
                          {truncate(run.task, 100)}
                        </Link>
                        {run.taskProgress && (
                          <RunProgressBar
                            done={run.taskProgress.done}
                            total={run.taskProgress.total}
                            runningStep={run.taskProgress.runningStep}
                            charter={run.charter}
                            isRunning={isRunning}
                            eta={etaMs != null ? { remainingMs: etaMs } : undefined}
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
                      <td className="px-4 py-3 text-right text-[oklch(0.58_0.010_250)]">
                        {run.memberCount ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-[oklch(0.58_0.010_250)]">
                        <LiveRelativeTime ts={run.lastActivityAt} />
                        <div className="text-[oklch(0.35_0.010_250)] text-[10px] mt-0.5">
                          started <LiveRelativeTime ts={run.started} />
                        </div>
                      </td>
                    </tr>
                  )
                })}
          </tbody>
        </table>
        {!isLoading && !error && runs?.items.length === 0 && (
          <div className="px-4 py-12 text-center text-[oklch(0.40_0.010_250)] text-sm">
            No runs found.
          </div>
        )}
      </div>

      {/* Pagination */}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-[oklch(0.40_0.010_250)]">
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </p>
          <div className="flex gap-2">
            <button
              disabled={!hasPrev}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="flex items-center gap-1 px-3 py-1.5 rounded-[var(--radius-md)] text-sm border border-[oklch(0.25_0.010_250)] bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)] disabled:opacity-40 hover:enabled:text-[oklch(0.95_0.005_250)]"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <button
              disabled={!hasNext}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-[var(--radius-md)] text-sm border border-[oklch(0.25_0.010_250)] bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)] disabled:opacity-40 hover:enabled:text-[oklch(0.95_0.005_250)]"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
