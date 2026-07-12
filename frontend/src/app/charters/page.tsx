'use client'

import Link from 'next/link'
import { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BookOpen, Layers } from 'lucide-react'
import { useCharters } from '@/lib/api'
import { SkeletonCard } from '@/components/ui/SkeletonCard'

function CharterCard({
  charter,
}: {
  charter: {
    name: string
    kind: string
    description?: string
    runCount: number
    lastRun?: string
    successRate?: number
  }
}) {
  return (
    <Link
      href={`/charters/${charter.name}`}
      className="block rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4 hover:bg-[oklch(0.15_0.010_250)] hover:border-[oklch(0.35_0.010_250)] transition-colors"
    >
      <div className="flex items-start justify-between mb-2">
        <div className="flex items-center gap-2">
          {charter.kind === 'chain' ? (
            <Layers className="w-4 h-4 text-[oklch(0.58_0.010_250)] shrink-0" />
          ) : (
            <BookOpen className="w-4 h-4 text-[oklch(0.58_0.010_250)] shrink-0" />
          )}
          <h3 className="font-mono text-sm font-medium text-[oklch(0.95_0.005_250)]">
            {charter.name}
          </h3>
        </div>
        <span className="text-xs px-1.5 py-0.5 rounded bg-[oklch(0.18_0.010_250)] text-[oklch(0.58_0.010_250)] font-mono">
          {charter.kind}
        </span>
      </div>

      {charter.description && (
        <p className="text-xs text-[oklch(0.58_0.010_250)] mb-3 line-clamp-2">
          {charter.description}
        </p>
      )}

      <div className="flex items-center gap-3 text-xs text-[oklch(0.40_0.010_250)]">
        <span>
          {charter.runCount} run{charter.runCount !== 1 ? 's' : ''}
        </span>
        {charter.successRate != null && charter.runCount > 0 && (
          <span
            className={
              charter.successRate >= 80
                ? 'text-[oklch(0.72_0.17_150)]'
                : charter.successRate >= 50
                  ? 'text-[oklch(0.80_0.17_80)]'
                  : 'text-[oklch(0.65_0.22_27)]'
            }
          >
            {charter.successRate.toFixed(0)}% success
          </span>
        )}
        {charter.lastRun && (
          <span>Last: {formatDistanceToNow(new Date(charter.lastRun), { addSuffix: true })}</span>
        )}
      </div>
    </Link>
  )
}

export default function ChartersPage() {
  const [page, setPage] = useState(1)
  const { data: charters, isLoading, error } = useCharters({ page, page_size: 100 })

  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Charters</h1>
        <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">
          All team and chain definitions
        </p>
      </div>

      {error && (
        <div className="rounded-[var(--radius-lg)] border border-[oklch(0.65_0.22_27/0.3)] bg-[oklch(0.65_0.22_27/0.1)] p-4 text-sm text-[oklch(0.65_0.22_27)]">
          Failed to load charters.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {isLoading
          ? Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)
          : charters?.items.map((c) => <CharterCard key={c.name} charter={c} />)}
      </div>

      {!isLoading && charters?.items.length === 0 && (
        <div className="py-16 text-center text-[oklch(0.40_0.010_250)] text-sm">
          No charters found. Check your <code className="text-xs font-mono">CHARTERS_DIR</code> env
          var.
        </div>
      )}
      {charters && charters.total > charters.page_size && (
        <nav aria-label="Charter pagination" className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous charter page"
            disabled={page === 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="rounded border border-white/10 px-3 py-2 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-zinc-400">Page {page}</span>
          <button
            type="button"
            aria-label="Next charter page"
            disabled={page * charters.page_size >= charters.total}
            onClick={() => setPage((value) => value + 1)}
            className="rounded border border-white/10 px-3 py-2 disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      )}
    </div>
  )
}
