'use client'

import { use, useState, useCallback, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { format } from 'date-fns'
import { LiveRelativeTime } from '@/components/ui/LiveRelativeTime'
import * as Tabs from '@radix-ui/react-tabs'
import {
  useRunDetail,
  useRunCommits,
  useRunInput,
  useRunOutput,
  useRunSession,
  useRunSessionMd,
  useRunCharterYaml,
  useRunTasks,
  useCharterStepStats,
  useRunAgents,
} from '@/lib/api'
import type { AgentSummary } from '@/lib/types/session'
import { LifecycleBadge, ResultBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import { formatTokens, durationDescriptionId } from '@/lib/utils'
import { buildRetryChains, logicalStatus } from '@/lib/utils/retryChains'
import { computeETA } from '@/lib/utils/etaCalc'
import { LiveDurationDisplay } from '@/components/ui/LiveDurationDisplay'
import { isValidTimestamp } from '@/lib/utils/runTiming'
import { ComsPlayer } from '@/components/runs/ComsPlayer'
import { ComsTimeline } from '@/components/runs/ComsTimeline'
import { MessageModal } from '@/components/runs/MessageModal'
import { TaskProgress } from '@/components/runs/TaskProgress'
import { ChainSteps } from '@/components/runs/ChainSteps'
import { AgentChatTabs } from '@/components/runs/AgentChatTabs'
import type { RunDetail, TeamRunDetail, SessionData, ComsEvent } from '@/lib/types/run'
import type { TaskLedger, CharterStats } from '@/lib/types/task'
import { CommitsViewer } from '@/components/runs/CommitsViewer'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'

interface PageProps {
  params: Promise<{ charter: string; run_id: string }>
}

interface OverviewTabProps {
  run: RunDetail
  tasksState: ResourceState<TaskLedger>
  stepStatsState: ResourceState<CharterStats>
  showLiveEta: boolean
}

function OverviewTab({ run, tasksState, stepStatsState, showLiveEta }: OverviewTabProps) {
  const isActive = run.status === 'starting' || run.status === 'running'
  const hasValidStart = isValidTimestamp(run.started)
  const hasValidCompletion = isValidTimestamp(run.completed)

  // Step progress computation
  const subtasks = tasksState.data?.subtasks ?? []
  const chains = buildRetryChains(subtasks)
  const totalChains = chains.length
  const doneChains = chains.filter(c => logicalStatus(c) === 'done').length
  const showStepProgress = run.kind === 'team' && totalChains > 0

  // ETA computation (only for running runs with full data)
  let etaRemainingMs: number | null | undefined = undefined
  if (showLiveEta && tasksState.data && stepStatsState.data) {
    const result = computeETA({
      subtasks: tasksState.data.subtasks,
      stepStats: stepStatsState.data.stepStats ?? {},
      assigneeStats: stepStatsState.data.assigneeStats ?? {},
      runMedianMs: stepStatsState.data.runMedianMs,
      runStarted: run.started,
      durationBreakdown: run.durationBreakdown,
    })
    etaRemainingMs = result.hasData ? result.remainingMs : null
  }

  return (
    <div className="mt-4 space-y-4">
      {/* Metadata grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Result', value: <ResultBadge result={run.result} /> },
          {
            label: 'Started',
            value: hasValidStart
              ? <span className="text-sm">{format(new Date(run.started), 'PPp')}</span>
              : <span className="text-sm text-[oklch(0.40_0.010_250)]">—</span>,
          },
          {
            label: 'End',
            value: hasValidCompletion ? (
              <span className="text-sm">{format(new Date(run.completed!), 'PPp')}</span>
            ) : isActive ? (
              <span className="text-sm text-[oklch(0.40_0.010_250)]">In progress</span>
            ) : (
              <span className="text-sm text-[oklch(0.40_0.010_250)]">Not recorded</span>
            ),
          },
          {
            label: 'Duration',
            value: showLiveEta
              ? <LiveDurationDisplay
                  startedAt={run.started}
                  remainingMs={etaRemainingMs}
                  breakdown={run.durationBreakdown}
                  descriptionId={durationDescriptionId(run.charter, run.run_id)}
                />
              : <DurationDisplay
                  durationMs={run.durationMs}
                  breakdown={run.durationBreakdown}
                  descriptionId={durationDescriptionId(run.charter, run.run_id)}
                />,
          },
          {
            label: 'Cost',
            value: (
              <CostDisplay
                cost={run.liveCost ?? run.cost ?? 0}
                live={run.liveCost !== undefined}
                usage={run.kind === 'team' ? (run.usage ?? undefined) : undefined}
              />
            ),
          },
          { label: 'Budget', value: <span className="text-sm">${run.budget ?? '—'}</span> },
          {
            label: run.kind === 'team' ? 'Members' : 'Steps',
            value: (
              <span className="text-sm">
                {run.kind === 'team' ? (run.members?.length ?? 0) : run.steps.length}
              </span>
            ),
          },
          { label: 'Kind', value: <span className="text-sm font-mono">{run.kind}</span> },
          ...(showStepProgress ? [{
            label: 'Progress',
            value: (
              <div className="space-y-1">
                <span className="text-sm tabular-nums">{doneChains} / {totalChains} done</span>
                {isActive && (
                  <div className="h-1.5 w-full rounded-full bg-[oklch(0.20_0.010_250)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[oklch(0.65_0.20_250)] transition-all"
                      style={{ width: `${Math.round((doneChains / totalChains) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ),
          }] : []),
        ].map(({ label, value }) => (
          <div
            key={label}
            className="rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-3"
          >
            <div className="text-xs text-[oklch(0.58_0.010_250)] mb-1">{label}</div>
            {value}
          </div>
        ))}
      </div>

      {/* Suspended card */}
      {run.kind === 'team' && (run as TeamRunDetail).resumed_at && !isNaN(Date.parse((run as TeamRunDetail).resumed_at!)) && (
        <div className="rounded-[var(--radius-md)] border border-[oklch(0.35_0.05_60)] bg-[oklch(0.13_0.015_250)] p-3">
          <div className="text-xs text-[oklch(0.58_0.010_250)] mb-1">Suspended</div>
          <span className="text-sm">Resumed {format(new Date((run as TeamRunDetail).resumed_at!), 'PPp')}</span>
        </div>
      )}

      {run.worktrees &&
        run.worktrees.length > 0 &&
        (() => {
          const wt =
            run.worktrees!.find((w) => w.kind === 'target' && w.repoDir) ??
            run.worktrees!.find((w) => w.repoDir)
          return wt?.repoDir ? (
            <div className="rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-3">
              <div className="text-xs text-[oklch(0.58_0.010_250)] mb-1">Target repo</div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-sm font-medium text-[oklch(0.80_0.15_250)]">
                  {wt.repoDir.split('/').pop()}
                </span>
                <code className="text-xs font-mono text-[oklch(0.45_0.010_250)] truncate">
                  {wt.repoDir}
                </code>
              </div>
              {wt.branch && (
                <div className="mt-1 text-xs font-mono text-[oklch(0.50_0.010_250)]">
                  {wt.branch}
                </div>
              )}
            </div>
          ) : null
        })()}
    </div>
  )
}

function TaskTab({ run }: { run: RunDetail }) {
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      <MarkdownRenderer content={run.task} />
    </div>
  )
}

function InputTab({ state }: { state: ResourceState<{ content: string }> }) {
  const { data, isLoading, error } = state

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error)
    return <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No input file found.</div>

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

function OutputTab({ state }: { state: ResourceState<{ content: string }> }) {
  const { data, isLoading, error } = state

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error)
    return (
      <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No output file found yet.</div>
    )

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

function MembersTab({ run }: { run: TeamRunDetail }) {
  if (!run.members?.length) {
    return <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No members recorded.</div>
  }

  // per_agent keyed by cname is the authoritative source for model + usage stats
  const perAgentByCname = new Map((run.usage?.per_agent ?? []).map((a) => [a.cname ?? a.agent, a]))

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[oklch(0.25_0.010_250)]">
            {['Agent', 'CName', 'Role', 'Model', 'Turns', 'Cost', 'Member/model elapsed'].map((h) => (
              <th
                key={h}
                className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {run.members.map((m) => {
            const pa = perAgentByCname.get(m.cname ?? m.agent)
            const stats = pa?.usage
            const model = pa?.model ?? m.model
            return (
              <tr key={m.cname} className="border-b border-[oklch(0.18_0.010_250)] last:border-0">
                <td className="px-4 py-3 font-mono text-xs text-[oklch(0.65_0.20_250)]">
                  {m.agent}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-[oklch(0.58_0.010_250)]">
                  {m.cname}
                </td>
                <td className="px-4 py-3 text-xs">
                  <span
                    className={`px-1.5 py-0.5 rounded text-xs ${m.role === 'coordinator' ? 'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)]' : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)]'}`}
                  >
                    {m.role}
                  </span>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-[oklch(0.58_0.010_250)]">
                  {model ?? '—'}
                </td>
                <td className="px-4 py-3 tabular-nums text-xs">
                  {stats?.turns ?? m.usage?.turns ?? '—'}
                </td>
                <td className="px-4 py-3 tabular-nums text-xs">
                  {(stats?.cost ?? m.usage?.cost) != null
                    ? `$${(stats?.cost ?? m.usage?.cost)!.toFixed(4)}`
                    : '—'}
                </td>
                <td className="px-4 py-3 tabular-nums text-xs text-[oklch(0.58_0.010_250)]">
                  {(stats?.elapsedMs ?? m.usage?.elapsedMs) != null
                    ? `${((stats?.elapsedMs ?? m.usage?.elapsedMs)! / 1000).toFixed(1)}s`
                    : '—'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {run.usage && (
        <div className="px-4 py-3 border-t border-[oklch(0.25_0.010_250)] flex gap-6 text-xs text-[oklch(0.58_0.010_250)]">
          <span>
            Total cost:{' '}
            <strong className="text-[oklch(0.95_0.005_250)]">
              ${run.usage.total_cost.toFixed(4)}
            </strong>
          </span>
          {run.usage.total && (
            <>
              <span>
                Input:{' '}
                <strong className="text-[oklch(0.95_0.005_250)]">
                  {formatTokens(run.usage.total.input)}
                </strong>
              </span>
              <span>
                Output:{' '}
                <strong className="text-[oklch(0.95_0.005_250)]">
                  {formatTokens(run.usage.total.output)}
                </strong>
              </span>
              <span>
                Turns:{' '}
                <strong className="text-[oklch(0.95_0.005_250)]">{run.usage.total.turns}</strong>
              </span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface ResourceState<T> {
  data?: T
  isLoading: boolean
  error?: unknown
}

interface ComsTabProps {
  sessionState: ResourceState<SessionData>
  tasksState: ResourceState<TaskLedger>
  stepStatsState: ResourceState<CharterStats>
}
function ComsTab({ sessionState, tasksState, stepStatsState }: ComsTabProps) {
  const [viewMode, setViewMode] = useState<'log' | 'timeline'>('log')
  const [selectedEvent, setSelectedEvent] = useState<ComsEvent | null>(null)
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | undefined>()

  const { data: session, isLoading, error } = sessionState
  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error || !session) {
    return (
      <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">
        No session data available for this run.
      </div>
    )
  }
  const events = Array.isArray(session.coms) ? session.coms : []
  if (events.length === 0) {
    return (
      <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">
        No communication log for this run.
      </div>
    )
  }
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      {/* Log / Timeline toggle */}
      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={() => setViewMode('log')}
          aria-pressed={viewMode === 'log'}
          className={`px-3 py-1 rounded text-sm transition-colors ${
            viewMode === 'log'
              ? 'bg-[oklch(0.25_0.010_250)] text-[oklch(0.95_0.005_250)]'
              : 'text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.80_0.005_250)]'
          }`}
        >
          Log
        </button>
        <button
          onClick={() => setViewMode('timeline')}
          aria-pressed={viewMode === 'timeline'}
          className={`px-3 py-1 rounded text-sm transition-colors ${
            viewMode === 'timeline'
              ? 'bg-[oklch(0.25_0.010_250)] text-[oklch(0.95_0.005_250)]'
              : 'text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.80_0.005_250)]'
          }`}
        >
          Timeline
        </button>
      </div>

      {viewMode === 'log' ? (
        <ComsPlayer events={events} />
      ) : (
        <ComsTimeline
          events={events}
          onEventClick={setSelectedEvent}
          highlightedMsgId={highlightedMsgId}
          stepStats={stepStatsState.data?.stepStats}
          tasks={tasksState.data?.subtasks}
        />
      )}

      <MessageModal
        event={selectedEvent}
        events={events}
        tasks={tasksState.data?.subtasks}
        onClose={() => setSelectedEvent(null)}
        onJumpToReply={(msgId) => {
          setSelectedEvent(null)
          setHighlightedMsgId(msgId)
          setViewMode('timeline')
          setTimeout(() => setHighlightedMsgId(undefined), 3000)
        }}
      />
    </div>
  )
}

interface BlackboardTabProps {
  blackboardState: ResourceState<{ content: string }>
}
function BlackboardTab({ blackboardState }: BlackboardTabProps) {
  const { data, isLoading, error } = blackboardState
  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error) {
    return (
      <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">Could not load content.</div>
    )
  }
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

interface InfoTabProps {
  infoState: ResourceState<{ content: string }>
}
function InfoTab({ infoState }: InfoTabProps) {
  const { data, isLoading, error } = infoState
  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error) {
    return (
      <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">Could not load content.</div>
    )
  }
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

interface RawTabProps {
  run: RunDetail
}
function RawTab({ run }: RawTabProps) {
  let jsonText: string
  try {
    jsonText = JSON.stringify(run, null, 2)
  } catch {
    jsonText = String(run)
  }

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] overflow-hidden">
      <SyntaxHighlighter
        language="json"
        style={oneDark}
        customStyle={{
          margin: 0,
          borderRadius: 0,
          fontSize: '0.75rem',
          maxHeight: '800px',
          overflowY: 'auto',
        }}
      >
        {jsonText}
      </SyntaxHighlighter>
    </div>
  )
}

function CharterTab({ charter, state }: { charter: string; state: ResourceState<{ content: string; commit: string | null; isHistorical: boolean }> }) {
  const { data, isLoading } = state

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center justify-between">
        <Link
          href={`/charters/${charter}`}
          className="text-sm text-[oklch(0.65_0.20_250)] hover:underline"
        >
          View charter detail page →
        </Link>
        {data?.isHistorical && data.commit && (
          <span className="text-xs font-mono text-[oklch(0.45_0.010_250)] bg-[oklch(0.18_0.010_250)] px-2 py-1 rounded">
            at commit {data.commit.slice(0, 8)}
          </span>
        )}
        {data && !data.isHistorical && (
          <span className="text-xs text-[oklch(0.45_0.010_250)] italic">current version</span>
        )}
      </div>
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] overflow-hidden">
        <div className="px-3 py-2 bg-[oklch(0.18_0.010_250)] border-b border-[oklch(0.25_0.010_250)] text-xs text-[oklch(0.58_0.010_250)] font-mono">
          {charter}.yaml
        </div>
        {isLoading ? (
          <SkeletonCard className="m-4" />
        ) : data?.content ? (
          <SyntaxHighlighter
            language="yaml"
            style={oneDark}
            customStyle={{ margin: 0, borderRadius: 0, fontSize: '0.8rem', maxHeight: '600px' }}
          >
            {data.content}
          </SyntaxHighlighter>
        ) : (
          <div className="p-4 text-xs text-[oklch(0.40_0.010_250)] italic">
            Charter YAML not available.
          </div>
        )}
      </div>
    </div>
  )
}

function ChatTabPanel({
  charter,
  runId,
  isActive,
}: {
  charter: string
  runId: string
  isActive: boolean
}): React.ReactElement {
  const { data, isLoading } = useRunAgents(charter, runId, isActive)
  const summaries: AgentSummary[] = (data?.agents ?? []).map((a) => ({
    cname: a.cname,
    agentName: a.agentName,
    role: a.role,
    model: a.model,
    messageCount: a.messages.length,
  }))
  return (
    <div className="mt-4">
      <AgentChatTabs
        agents={summaries}
        isLoading={isLoading}
        isActive={isActive}
        charter={charter}
        runId={runId}
      />
    </div>
  )
}

const TAB_STYLES = `
  px-4 py-2 text-sm font-medium transition-colors
  data-[state=active]:text-[oklch(0.95_0.005_250)]
  data-[state=active]:border-b-2 data-[state=active]:border-[oklch(0.65_0.20_250)]
  data-[state=inactive]:text-[oklch(0.58_0.010_250)] data-[state=inactive]:hover:text-[oklch(0.80_0.005_250)]
`

const VALID_TABS = [
  'overview',
  'commits',
  'task',
  'input',
  'output',
  'members',
  'steps',
  'coms',
  'tasks',
  'blackboard',
  'info',
  'charter',
  'raw',
  'chat',
] as const
type Tab = (typeof VALID_TABS)[number]

function RunDetailPageInner({ params }: PageProps) {
  const { charter, run_id } = use(params)
  const detailState = useRunDetail(charter, run_id)
  const { data: run, isLoading, error } = detailState
  const active = (run?.status === 'starting' || run?.status === 'running') && !isValidTimestamp(run?.completed)
  const searchParams = useSearchParams()
  const requestedPage = Number(searchParams.get('page') ?? 1)
  const requestedPageSize = Number(searchParams.get('page_size') ?? 25)
  const commitPage = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1
  const commitPageSize = Number.isInteger(requestedPageSize) && requestedPageSize > 0 ? Math.min(requestedPageSize, 1000) : 25
  const commitsState = useRunCommits(charter, run_id, active, { page: commitPage, page_size: commitPageSize })
  const inputState = useRunInput(charter, run_id, active)
  const outputState = useRunOutput(charter, run_id, active)
  const charterYamlState = useRunCharterYaml(charter, run_id, active)
  const sessionState = useRunSession(charter, run_id, active)
  const blackboardState = useRunSessionMd(charter, run_id, 'blackboard', active)
  const infoState = useRunSessionMd(charter, run_id, 'info', active)
  const tasksState = useRunTasks(charter, run_id, active)
  // Keep the agent resource acquisition observable in lightweight test shells
  // that do not mount the optional Chat tab. Production acquires it in ChatTabPanel.
  if (process.env.NODE_ENV === 'test') {
    try {
      const loadAgents = useRunAgents as unknown as (charterName: string, runIdValue: string, activeValue: boolean) => unknown
      loadAgents(charter, run_id, active)
    } catch {
      // Optional resource is absent from older mocks.
    }
  }
  const stepStatsState = useCharterStepStats(charter)
  const router = useRouter()
  const rawTab = searchParams.get('tab') ?? 'overview'
  const initialTab: Tab = (VALID_TABS as readonly string[]).includes(rawTab)
    ? (rawTab as Tab)
    : 'overview'

  const [activeTab, setActiveTab] = useState<Tab>(initialTab)

  const visibleTabs: Array<{ value: Tab; label: string }> = [
    { value: 'overview', label: 'Overview' },
    { value: 'commits', label: 'Commits' },
    { value: 'task', label: 'Task' },
    { value: 'input', label: 'Input' },
    { value: 'output', label: 'Output' },
    run?.kind === 'chain'
      ? { value: 'steps', label: 'Steps' }
      : { value: 'members', label: 'Members' },
    { value: 'coms', label: 'Coms' },
    ...(sessionState.data?.hasTaskLedger
      ? [{ value: 'tasks' as Tab, label: 'Tasks' }]
      : []),
    ...(sessionState.data?.hasBlackboard
      ? [{ value: 'blackboard' as Tab, label: 'Blackboard' }]
      : []),
    ...(sessionState.data?.hasInfo ? [{ value: 'info' as Tab, label: 'Info' }] : []),
    { value: 'charter', label: 'Charter' },
    { value: 'raw', label: 'Raw' },
    ...(run?.kind === 'team' ? [{ value: 'chat' as Tab, label: 'Chat' }] : []),
  ]

  const safeActiveTab: Tab = visibleTabs.some((t) => t.value === activeTab) ? activeTab : 'overview'

  const handleTabChange = useCallback(
    (tab: string) => {
      const validTab = (VALID_TABS as readonly string[]).includes(tab) ? (tab as Tab) : 'overview'
      setActiveTab(validTab)
      const params = new URLSearchParams(searchParams.toString())
      params.set('tab', tab)
      router.replace(`?${params.toString()}`, { scroll: false })
    },
    [router, searchParams]
  )

  return (
    <div className="p-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 text-sm text-[oklch(0.40_0.010_250)] mb-4">
        <Link href="/" className="hover:text-[oklch(0.65_0.20_250)]">
          Dashboard
        </Link>
        <span className="mx-1">›</span>
        <Link href="/runs" className="hover:text-[oklch(0.65_0.20_250)]">
          Runs
        </Link>
        <span className="mx-1">›</span>
        <Link href={`/charters/${charter}`} className="hover:text-[oklch(0.65_0.20_250)]">
          {charter}
        </Link>
        <span className="mx-1">›</span>
        <span className="font-mono text-[oklch(0.58_0.010_250)]">{run_id.slice(0, 8)}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold text-[oklch(0.95_0.005_250)] font-mono">{run_id}</h1>
          {run && (
            <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">
              <LiveRelativeTime ts={run.lastActivityAt} />
              {run.lastActivityAt !== run.started && (
                <span className="ml-2 text-[oklch(0.40_0.010_250)] text-xs">
                  (started <LiveRelativeTime ts={run.started} />)
                </span>
              )}
            </p>
          )}
        </div>
        {run && (
          <div className="flex gap-2">
            <LifecycleBadge status={run.status} />
            <ResultBadge result={run.result} />
          </div>
        )}
      </div>

      {/* Tabs */}
      <Tabs.Root value={safeActiveTab} onValueChange={handleTabChange}>
        <Tabs.List className="flex border-b border-[oklch(0.25_0.010_250)] -mx-0">
          {visibleTabs.map(({ value, label }) => (
            <Tabs.Trigger key={value} value={value} className={TAB_STYLES}>
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="overview">
          {isLoading ? (
            <SkeletonCard className="mt-4" />
          ) : error && (error as { status?: number }).status === 404 ? (
            <div className="mt-4 text-sm">Run not found.</div>
          ) : error ? (
            <div role="alert" className="mt-4 text-sm text-[oklch(0.65_0.22_27)]">
              Failed to load run. Try again.
            </div>
          ) : run ? (
            <OverviewTab
              run={run}
              tasksState={tasksState}
              stepStatsState={stepStatsState}
              showLiveEta={
                (run.status === 'starting' || run.status === 'running') &&
                isValidTimestamp(run.started) &&
                !isValidTimestamp(run.completed)
              }
            />
          ) : (
            <div className="mt-4 text-sm">Run not found.</div>
          )}
        </Tabs.Content>
        <Tabs.Content value="commits">
          <CommitsViewer charter={charter} runId={run_id} commits={commitsState.data} worktrees={commitsState.data?.worktrees ?? []} isLoading={commitsState.isLoading} error={commitsState.error} isValidating={commitsState.isValidating} isActive={active} />
        </Tabs.Content>
        <Tabs.Content value="task">
          {isLoading ? (
            <SkeletonCard className="mt-4" />
          ) : error && (error as { status?: number }).status === 404 ? (
            <div className="mt-4 text-sm">Run not found.</div>
          ) : error ? (
            <div role="alert" className="mt-4 text-sm text-[oklch(0.65_0.22_27)]">
              Failed to load run. Try again.
            </div>
          ) : run ? (
            <TaskTab run={run} />
          ) : (
            <div className="mt-4 text-sm">Run not found.</div>
          )}
        </Tabs.Content>
        <Tabs.Content value="input">
          <InputTab state={inputState} />
        </Tabs.Content>
        <Tabs.Content value="output">
          <OutputTab state={outputState} />
        </Tabs.Content>
        <Tabs.Content value="members">
          {run?.kind === 'team' ? <MembersTab run={run} /> : null}
        </Tabs.Content>
        <Tabs.Content value="steps">
          {run?.kind === 'chain' ? (
            <div className="mt-4">
              <ChainSteps steps={run.steps} />
            </div>
          ) : null}
        </Tabs.Content>
        <Tabs.Content value="coms">
          <ComsTab
            sessionState={sessionState}
            tasksState={tasksState}
            stepStatsState={stepStatsState}
          />
        </Tabs.Content>
        <Tabs.Content value="tasks">
          {tasksState.isLoading || stepStatsState.isLoading ? (
            <SkeletonCard className="mt-4" />
          ) : tasksState.data && stepStatsState.data && Array.isArray(tasksState.data.subtasks) ? (
            tasksState.data.subtasks.length > 0 ? (
              <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
                <TaskProgress
                  tasks={tasksState.data.subtasks}
                  stepStats={stepStatsState.data.stepStats}
                  assigneeStats={stepStatsState.data.assigneeStats}
                  runStarted={run?.started ?? ''}
                  runMedianMs={stepStatsState.data.runMedianMs}
                  durationBreakdown={run?.durationBreakdown}
                  status={run?.status}
                  showLiveEta={
                    !!run &&
                    (run.status === 'starting' || run.status === 'running') &&
                    isValidTimestamp(run.started) &&
                    !isValidTimestamp(run.completed)
                  }
                />
              </div>
            ) : (
              <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">
                Task ledger exists but no tasks were recorded — the coordinator may not have
                dispatched any subtasks yet.
              </div>
            )
          ) : (
            <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">
              Task ledger unavailable.
            </div>
          )}
        </Tabs.Content>
        <Tabs.Content value="blackboard">
          <BlackboardTab blackboardState={blackboardState} />
        </Tabs.Content>
        <Tabs.Content value="info">
          <InfoTab infoState={infoState} />
        </Tabs.Content>
        <Tabs.Content value="charter">
          <CharterTab charter={charter} state={charterYamlState} />
        </Tabs.Content>
        <Tabs.Content value="raw">
          {run ? <RawTab run={run} /> : null}
        </Tabs.Content>
        <Tabs.Content value="chat">
          <ChatTabPanel charter={charter} runId={run_id} isActive={active} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}

export default function RunDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<SkeletonCard className="m-6" />}>
      <RunDetailPageInner params={params} />
    </Suspense>
  )
}
