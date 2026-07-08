'use client'

import { use } from 'react'
import Link from 'next/link'
import { formatDistanceToNow, format } from 'date-fns'
import * as Tabs from '@radix-ui/react-tabs'
import { ChevronRight } from 'lucide-react'
import { useRunDetail, useRunInput, useRunOutput } from '@/lib/api'
import { OutcomeBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'
import { JsonViewer } from '@/components/ui/JsonViewer'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import { formatTokens } from '@/lib/utils'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'

interface PageProps {
  params: Promise<{ charter: string; run_id: string }>
}

function OverviewTab({ charter, runId }: { charter: string; runId: string }) {
  const { data: run, isLoading } = useRunDetail(charter, runId)

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (!run) return <div className="mt-4 text-sm text-[oklch(0.65_0.22_27)]">Run not found.</div>

  return (
    <div className="mt-4 space-y-4">
      {/* Task */}
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
        <h3 className="text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider mb-2">Task</h3>
        <p className="text-sm text-[oklch(0.85_0.005_250)] leading-relaxed whitespace-pre-wrap">{run.task}</p>
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Outcome', value: <OutcomeBadge outcome={run.outcome} /> },
          { label: 'Started', value: <span className="text-sm">{format(new Date(run.started), 'PPp')}</span> },
          { label: 'Completed', value: run.completed ? <span className="text-sm">{format(new Date(run.completed), 'PPp')}</span> : <span className="text-sm text-[oklch(0.40_0.010_250)]">In progress</span> },
          { label: 'Duration', value: <DurationDisplay durationMs={run.durationMs} /> },
          { label: 'Cost', value: <CostDisplay cost={run.cost} usage={run.usage} /> },
          { label: 'Budget', value: <span className="text-sm">${run.budget}</span> },
          { label: 'Members', value: <span className="text-sm">{run.members?.length ?? 0}</span> },
          { label: 'Kind', value: <span className="text-sm font-mono">{run.kind}</span> },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-3">
            <div className="text-xs text-[oklch(0.58_0.010_250)] mb-1">{label}</div>
            {value}
          </div>
        ))}
      </div>

      {run.worktree && (
        <div className="rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-3">
          <div className="text-xs text-[oklch(0.58_0.010_250)] mb-1">Worktree</div>
          <code className="text-xs font-mono text-[oklch(0.80_0.10_250)]">{run.worktree}</code>
        </div>
      )}

      <JsonViewer data={run} label="Raw manifest" />
    </div>
  )
}

function InputTab({ charter, runId }: { charter: string; runId: string }) {
  const { data, isLoading, error } = useRunInput(charter, runId)

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error) return <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No input file found.</div>

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

function OutputTab({ charter, runId }: { charter: string; runId: string }) {
  const { data, isLoading, error } = useRunOutput(charter, runId)

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (error) return <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No output file found yet.</div>

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6">
      <MarkdownRenderer content={data?.content ?? ''} />
    </div>
  )
}

function MembersTab({ charter, runId }: { charter: string; runId: string }) {
  const { data: run, isLoading } = useRunDetail(charter, runId)

  if (isLoading) return <SkeletonCard className="mt-4" />
  if (!run?.members?.length) {
    return <div className="mt-4 text-sm text-[oklch(0.40_0.010_250)]">No members recorded.</div>
  }

  return (
    <div className="mt-4 rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[oklch(0.25_0.010_250)]">
            {['Agent', 'CName', 'Role', 'Model', 'Turns', 'Cost', 'Elapsed'].map((h) => (
              <th key={h} className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {run.members.map((m) => (
            <tr key={m.cname} className="border-b border-[oklch(0.18_0.010_250)] last:border-0">
              <td className="px-4 py-3 font-mono text-xs text-[oklch(0.65_0.20_250)]">{m.agent}</td>
              <td className="px-4 py-3 font-mono text-xs text-[oklch(0.58_0.010_250)]">{m.cname}</td>
              <td className="px-4 py-3 text-xs">
                <span className={`px-1.5 py-0.5 rounded text-xs ${m.role === 'coordinator' ? 'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)]' : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)]'}`}>
                  {m.role}
                </span>
              </td>
              <td className="px-4 py-3 font-mono text-xs text-[oklch(0.58_0.010_250)]">{m.model ?? '—'}</td>
              <td className="px-4 py-3 tabular-nums text-xs">{m.usage?.turns ?? '—'}</td>
              <td className="px-4 py-3 tabular-nums text-xs">
                {m.usage?.cost != null ? `$${m.usage.cost.toFixed(4)}` : '—'}
              </td>
              <td className="px-4 py-3 tabular-nums text-xs text-[oklch(0.58_0.010_250)]">
                {m.usage?.elapsedMs != null ? `${(m.usage.elapsedMs / 1000).toFixed(1)}s` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {run.usage && (
        <div className="px-4 py-3 border-t border-[oklch(0.25_0.010_250)] flex gap-6 text-xs text-[oklch(0.58_0.010_250)]">
          <span>Total cost: <strong className="text-[oklch(0.95_0.005_250)]">${run.usage.total_cost.toFixed(4)}</strong></span>
          <span>Input: <strong className="text-[oklch(0.95_0.005_250)]">{formatTokens(run.usage.total.input)}</strong></span>
          <span>Output: <strong className="text-[oklch(0.95_0.005_250)]">{formatTokens(run.usage.total.output)}</strong></span>
          <span>Turns: <strong className="text-[oklch(0.95_0.005_250)]">{run.usage.total.turns}</strong></span>
        </div>
      )}
    </div>
  )
}

function CharterTab({ charter }: { charter: string }) {
  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center gap-2">
        <Link href={`/charters/${charter}`} className="text-sm text-[oklch(0.65_0.20_250)] hover:underline">
          View full charter detail →
        </Link>
      </div>
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] overflow-hidden">
        <div className="px-3 py-2 bg-[oklch(0.18_0.010_250)] border-b border-[oklch(0.25_0.010_250)] text-xs text-[oklch(0.58_0.010_250)] font-mono">
          {charter}.yaml
        </div>
        <div className="text-xs text-[oklch(0.40_0.010_250)] p-4 italic">
          Open the charter detail page to view the full YAML definition.
        </div>
      </div>
    </div>
  )
}

const TAB_STYLES = `
  px-4 py-2 text-sm font-medium transition-colors
  data-[state=active]:text-[oklch(0.95_0.005_250)]
  data-[state=active]:border-b-2 data-[state=active]:border-[oklch(0.65_0.20_250)]
  data-[state=inactive]:text-[oklch(0.58_0.010_250)] data-[state=inactive]:hover:text-[oklch(0.80_0.005_250)]
`

export default function RunDetailPage({ params }: PageProps) {
  const { charter, run_id } = use(params)
  const { data: run } = useRunDetail(charter, run_id)

  return (
    <div className="p-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 text-sm text-[oklch(0.40_0.010_250)] mb-4">
        <Link href="/" className="hover:text-[oklch(0.65_0.20_250)]">Dashboard</Link>
        <ChevronRight className="w-3 h-3" />
        <Link href="/runs" className="hover:text-[oklch(0.65_0.20_250)]">Runs</Link>
        <ChevronRight className="w-3 h-3" />
        <Link href={`/charters/${charter}`} className="hover:text-[oklch(0.65_0.20_250)]">{charter}</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="font-mono text-[oklch(0.58_0.010_250)]">{run_id.slice(0, 8)}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold text-[oklch(0.95_0.005_250)] font-mono">{run_id}</h1>
          {run && (
            <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">
              {formatDistanceToNow(new Date(run.started), { addSuffix: true })}
            </p>
          )}
        </div>
        {run?.outcome && <OutcomeBadge outcome={run.outcome} />}
      </div>

      {/* Tabs */}
      <Tabs.Root defaultValue="overview">
        <Tabs.List className="flex border-b border-[oklch(0.25_0.010_250)] -mx-0">
          {[
            { value: 'overview', label: 'Overview' },
            { value: 'input', label: 'Input' },
            { value: 'output', label: 'Output' },
            { value: 'members', label: 'Members' },
            { value: 'charter', label: 'Charter' },
          ].map(({ value, label }) => (
            <Tabs.Trigger key={value} value={value} className={TAB_STYLES}>
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="overview">
          <OverviewTab charter={charter} runId={run_id} />
        </Tabs.Content>
        <Tabs.Content value="input">
          <InputTab charter={charter} runId={run_id} />
        </Tabs.Content>
        <Tabs.Content value="output">
          <OutputTab charter={charter} runId={run_id} />
        </Tabs.Content>
        <Tabs.Content value="members">
          <MembersTab charter={charter} runId={run_id} />
        </Tabs.Content>
        <Tabs.Content value="charter">
          <CharterTab charter={charter} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}
