'use client'

import { use } from 'react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import { ChevronRight } from 'lucide-react'
import { useCharterDetail } from '@/lib/api'
import { OutcomeBadge } from '@/components/ui/OutcomeBadge'
import { CostDisplay } from '@/components/ui/CostDisplay'
import { DurationDisplay } from '@/components/ui/DurationDisplay'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { truncate, shortRunId } from '@/lib/utils'

interface PageProps {
  params: Promise<{ name: string }>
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
        <Link href="/" className="hover:text-[oklch(0.65_0.20_250)]">Dashboard</Link>
        <ChevronRight className="w-3 h-3" />
        <Link href="/charters" className="hover:text-[oklch(0.65_0.20_250)]">Charters</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="font-mono text-[oklch(0.58_0.010_250)]">{name}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold font-mono text-[oklch(0.95_0.005_250)]">{charter.name}</h1>
          {charter.description && (
            <p className="text-sm text-[oklch(0.58_0.010_250)] mt-1">{charter.description}</p>
          )}
        </div>
        <span className="text-xs px-2 py-1 rounded bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)] font-mono">
          {charter.kind}
        </span>
      </div>

      {/* Members / Steps */}
      {charter.members && charter.members.length > 0 && (
        <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[oklch(0.25_0.010_250)]">
            <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)]">Members</h2>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[oklch(0.25_0.010_250)]">
                {['Agent', 'CName', 'Role', 'Model'].map((h) => (
                  <th key={h} className="text-left px-4 py-2 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {charter.members.map((m, i) => (
                <tr key={i} className="border-b border-[oklch(0.18_0.010_250)] last:border-0">
                  <td className="px-4 py-2 font-mono text-xs text-[oklch(0.65_0.20_250)]">{m.agent}</td>
                  <td className="px-4 py-2 font-mono text-xs text-[oklch(0.58_0.010_250)]">{m.cname ?? '—'}</td>
                  <td className="px-4 py-2 text-xs">
                    <span className={`px-1.5 py-0.5 rounded text-xs ${m.role === 'coordinator' ? 'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)]' : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)]'}`}>
                      {m.role ?? 'specialist'}
                    </span>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-[oklch(0.58_0.010_250)]">{m.model ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
                  {['Run ID', 'Task', 'Outcome', 'Cost', 'Duration', 'Started'].map((h) => (
                    <th key={h} className="text-left px-4 py-3 text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {charter.recentRuns.map((run) => (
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
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <Link
                        href={`/runs/${charter.name}/${run.run_id}`}
                        className="text-xs text-[oklch(0.85_0.005_250)] hover:underline"
                      >
                        {truncate(run.task, 80)}
                      </Link>
                    </td>
                    <td className="px-4 py-3"><OutcomeBadge outcome={run.outcome} /></td>
                    <td className="px-4 py-3">
                      {run.cost != null ? <CostDisplay cost={run.cost} /> : <span className="text-[oklch(0.40_0.010_250)] text-sm">—</span>}
                    </td>
                    <td className="px-4 py-3"><DurationDisplay durationMs={run.durationMs} /></td>
                    <td className="px-4 py-3 text-xs text-[oklch(0.58_0.010_250)]">
                      {formatDistanceToNow(new Date(run.started), { addSuffix: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2">
            <Link href={`/runs?charter=${charter.name}`} className="text-xs text-[oklch(0.65_0.20_250)] hover:underline">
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
