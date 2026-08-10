'use client'

import { use, useState } from 'react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { ChevronRight, ChevronDown, FileText } from 'lucide-react'
import { useCharterDetail, useAgentDetail } from '@/lib/api'
import { DeleteCharterDialog } from '@/components/charters/DeleteCharterDialog'
import { MarkdownRenderer } from '@/components/ui/MarkdownRenderer'
import { LifecycleBadge, ResultBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { truncate, shortRunId, durationDescriptionId } from '@/lib/utils'

interface PageProps {
  params: Promise<{ name: string }>
}

function AgentRow({ member }: { member: import('@/lib/types/charter').CharterMember }) {
  const [expanded, setExpanded] = useState(false)
  const { data: agent, isLoading } = useAgentDetail(expanded ? member.agent : null)

  return (
    <div>
      <div className="flex items-center gap-3 px-4 py-2.5">
        <span className="font-mono text-xs text-[oklch(0.65_0.20_250)] w-40 shrink-0">
          {member.agent}
        </span>
        <span className="font-mono text-xs text-[oklch(0.58_0.010_250)] w-32 shrink-0">
          {member.cname ?? '—'}
        </span>
        <span
          className={`px-1.5 py-0.5 rounded text-xs shrink-0 ${
            member.role === 'coordinator'
              ? 'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)]'
              : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)]'
          }`}
        >
          {member.role ?? 'specialist'}
        </span>
        {member.model && (
          <span className="font-mono text-xs text-[oklch(0.45_0.010_250)]">{member.model}</span>
        )}
        <button
          onClick={() => setExpanded(!expanded)}
          className="ml-auto flex items-center gap-1 text-xs text-[oklch(0.45_0.010_250)] hover:text-[oklch(0.65_0.20_250)] transition-colors"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>{expanded ? 'hide' : 'agent.md'}</span>
          <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {expanded && (
        <div className="border-t border-[oklch(0.18_0.010_250)] bg-[oklch(0.11_0.012_250)] px-6 py-4">
          {isLoading && <div className="text-xs text-[oklch(0.40_0.010_250)]">Loading…</div>}
          {!isLoading && !agent && (
            <div className="text-xs text-[oklch(0.40_0.010_250)] italic">
              Agent definition not found for &ldquo;{member.agent}&rdquo;.
            </div>
          )}
          {agent && <MarkdownRenderer content={agent.raw} />}
        </div>
      )}
    </div>
  )
}

export default function CharterDetailPage({ params }: PageProps) {
  const { name } = use(params)
  const { data: charter, isLoading, error } = useCharterDetail(name)

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    )
  }

  if (error || !charter) {
    return (
      <div className="p-6">
        <div className="text-sm text-[oklch(0.65_0.22_27)]">
          Charter &ldquo;{name}&rdquo; not found.
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 text-sm text-[oklch(0.40_0.010_250)]">
        <Link href="/" className="hover:text-[oklch(0.65_0.20_250)]">
          Dashboard
        </Link>
        <ChevronRight className="w-3 h-3" />
        <Link href="/charters" className="hover:text-[oklch(0.65_0.20_250)]">
          Charters
        </Link>
        <ChevronRight className="w-3 h-3" />
        <span className="font-mono text-[oklch(0.58_0.010_250)]">{name}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold font-mono text-[oklch(0.95_0.005_250)]">
            {charter.name}
          </h1>
          {charter.description && (
            <p className="text-sm text-[oklch(0.58_0.010_250)] mt-1">{charter.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs px-2 py-1 rounded bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)] font-mono">
            {charter.kind}
          </span>
          <DeleteCharterDialog charterName={charter.name} />
        </div>
      </div>

      {/* Members / Steps */}
      {charter.members && charter.members.length > 0 && (
        <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[oklch(0.25_0.010_250)]">
            <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)]">Members</h2>
          </div>
          <div className="divide-y divide-[oklch(0.18_0.010_250)]">
            {charter.members.map((m, i) => (
              <AgentRow key={i} member={m} />
            ))}
          </div>
        </div>
      )}

      {/* Charter YAML */}
      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] overflow-hidden">
        <div className="px-4 py-3 bg-[oklch(0.18_0.010_250)] border-b border-[oklch(0.25_0.010_250)] flex items-center justify-between">
          <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)]">Charter definition</h2>
          <span className="text-xs font-mono text-[oklch(0.40_0.010_250)]">{name}.yaml</span>
        </div>
        <SyntaxHighlighter
          language="yaml"
          style={oneDark}
          customStyle={{ margin: 0, borderRadius: 0, fontSize: '0.8rem', maxHeight: '500px' }}
        >
          {charter.raw}
        </SyntaxHighlighter>
      </div>

      {/* Recent runs */}
      {charter.recentRuns && charter.recentRuns.length > 0 && (
        <div>
          <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)] mb-3">Recent runs</h2>
          <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[oklch(0.25_0.010_250)]">
                  {['Run ID', 'Task', 'Outcome', 'Cost', 'Duration', 'Active'].map((h) => (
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
                {charter.recentRuns.map((run) => {
                  const displayCost = run.liveCost ?? run.cost
                  return (
                    <tr
                    key={run.run_id}
                    className="border-b border-[oklch(0.18_0.010_250)] last:border-0 hover:bg-[oklch(0.15_0.010_250)] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/runs/${charter.name}/${run.run_id}`}
                        className="font-mono text-xs text-[oklch(0.65_0.20_250)] hover:underline"
                      >
                        {shortRunId(run.run_id)}
                      </Link>
                      <Link href={run.project == null ? '/runs?project=__none__' : `/runs?project=${encodeURIComponent(run.project)}`} className="mt-1 block text-[10px] text-[oklch(0.65_0.20_250)] hover:underline">
                        {run.project ?? 'Unassigned'}
                      </Link>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <Link
                        href={`/runs/${charter.name}/${run.run_id}`}
                        className="text-xs text-[oklch(0.85_0.005_250)] hover:underline"
                      >
                        {truncate(run.task, 80)}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <LifecycleBadge status={run.status} />
                        <ResultBadge result={run.result} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {displayCost != null ? (
                        <CostDisplay cost={displayCost} live={run.liveCost !== undefined} />
                      ) : (
                        <span className="text-[oklch(0.40_0.010_250)] text-sm">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <DurationDisplay
                        durationMs={run.durationMs}
                        breakdown={run.durationBreakdown}
                        descriptionId={durationDescriptionId(charter.name, run.run_id)}
                        estimateLabel={run.durationBreakdown?.wallClockQuality === 'heuristic' ? 'Snapshot estimate' : undefined}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-[oklch(0.58_0.010_250)]">
                      <>{formatDistanceToNow(new Date(run.lastActivityAt), { addSuffix: true })}
                      <div className="text-[oklch(0.35_0.010_250)] text-[10px] mt-0.5">
                        started {formatDistanceToNow(new Date(run.started), { addSuffix: true })}
                      </div></>
                    </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2">
            <Link
              href={`/runs?charter=${charter.name}`}
              className="text-xs text-[oklch(0.65_0.20_250)] hover:underline"
            >
              View all runs for this charter →
            </Link>
          </div>
        </div>
      )}

      {(!charter.recentRuns || charter.recentRuns.length === 0) && (
        <div className="py-8 text-center text-[oklch(0.40_0.010_250)] text-sm">
          No runs yet for this charter.
        </div>
      )}
    </div>
  )
}
