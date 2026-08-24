'use client'

import Link from 'next/link'
import { useState } from 'react'
import { FolderKanban, ChevronLeft, ChevronRight } from 'lucide-react'
import { useProjects } from '@/lib/api'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import type { ProjectSummary } from '@/lib/types/run'
import { formatCost } from '@/lib/utils'

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const label = project.project ?? 'Unassigned'
  const href = project.project === null ? '/runs?project=__none__' : `/runs?project=${encodeURIComponent(project.project)}`
  return (
    <Link href={href} aria-label={`${label} project`} className="block rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4 hover:bg-[oklch(0.15_0.010_250)] transition-colors">
      <div className="flex items-center gap-2 mb-3">
        <FolderKanban className="w-4 h-4 text-[oklch(0.65_0.20_250)]" aria-hidden="true" />
        <h2 className="font-mono text-sm font-medium text-[oklch(0.95_0.005_250)]">{label}</h2>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs text-[oklch(0.58_0.010_250)]">
        <span>{project.runCount} run{project.runCount === 1 ? '' : 's'}</span>
        <span>{project.activeRuns} active</span>
        <span>{project.successRate.toFixed(0)}% success</span>
        <span>{formatCost(project.totalCost)} total cost</span>
        {project.lastRun && <span>Last {new Date(project.lastRun).toLocaleDateString()}</span>}
      </div>
    </Link>
  )
}

export default function ProjectsPage() {
  const [page, setPage] = useState(1)
  const { data, isLoading, error } = useProjects({ page, page_size: 20 })
  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Projects</h1>
        <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">Runs grouped by target project</p>
      </div>
      {error && <div role="alert" className="rounded-[var(--radius-lg)] border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">Failed to load projects.</div>}
      {isLoading && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3" aria-label="Loading projects">{Array.from({ length: 8 }, (_, index) => <SkeletonCard key={index} />)}</div>}
      {!isLoading && !error && data?.items.length === 0 && <div className="py-16 text-center text-[oklch(0.40_0.010_250)] text-sm">No projects found.</div>}
      {!isLoading && !error && data && data.items.length > 0 && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">{data.items.map((project) => <ProjectCard key={project.project ?? '__none__'} project={project} />)}</div>}
      {data && <div className="flex items-center justify-between"><span className="text-xs text-[oklch(0.58_0.010_250)]">{data.total} project{data.total === 1 ? '' : 's'}</span><nav aria-label="Project pagination" className="flex items-center gap-2"><button type="button" aria-label="Previous project page" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="flex items-center gap-1 px-3 py-1.5 rounded border border-white/10 disabled:opacity-40"><ChevronLeft className="w-3.5 h-3.5" /> Previous</button><span className="text-xs text-zinc-400">Page {page}</span><button type="button" aria-label="Next project page" disabled={page * data.page_size >= data.total} onClick={() => setPage((value) => value + 1)} className="flex items-center gap-1 px-3 py-1.5 rounded border border-white/10 disabled:opacity-40">Next <ChevronRight className="w-3.5 h-3.5" /></button></nav></div>}
    </div>
  )
}
