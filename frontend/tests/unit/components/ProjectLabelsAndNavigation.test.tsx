import React from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({ useRuns: vi.fn(), useStats: vi.fn() }))
vi.mock('@/lib/api', () => hooks)
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a>,
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/projects' }))

beforeEach(() => {
  vi.resetModules()
  hooks.useStats.mockReset().mockReturnValue({ data: { activeRuns: 0 } })
  hooks.useRuns.mockReset().mockReturnValue({
    data: {
      items: [{
        charter: 'c', run_id: 'r', task: 'unassigned work', started: '2026-08-01T00:00:00Z',
        lastActivityAt: '2026-08-01T00:00:00Z', completed: null, outcome: null,
        status: 'completed', result: 'success', cost: null, project: null, targetDir: undefined,
      }], total: 1,
    }, isLoading: false, error: undefined,
  })
})

describe('project labels in existing surfaces and navigation', () => {
  it('labels an unassigned recent run and links the project navigation item', async () => {
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getByText('Unassigned')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Unassigned' })).toHaveAttribute('href', expect.stringContaining('project=__none__'))
  })

  it('adds a Projects navigation link with an accessible label and active route', async () => {
    const { AppShell } = await import('@/components/shell/AppShell')
    render(<AppShell><h1>Content</h1></AppShell>)
    const projects = screen.getByRole('link', { name: /projects/i })
    expect(projects).toHaveAttribute('href', '/projects')
    expect(projects.className).toContain('bg-')
    expect(screen.getByRole('navigation')).toContainElement(projects)
  })

  it('renders active list duration as a non-ticking snapshot estimate with unique row descriptions', async () => {
    hooks.useRuns.mockReturnValue({
      data: { items: [
        { charter: 'c', run_id: 'r1', task: 'first active', started: '2026-08-01T00:00:00Z', lastActivityAt: '2026-08-01T00:00:00Z', completed: null, outcome: null, status: 'running', result: 'unknown', cost: null, durationMs: 60_000, durationBreakdown: { wallClockMs: 60_000, processingMs: 30_000, idleMs: 30_000, wallClockQuality: 'heuristic', processingQuality: 'heuristic', idleQuality: 'heuristic', wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger' } },
        { charter: 'c', run_id: 'r2', task: 'second active', started: '2026-08-01T00:00:00Z', lastActivityAt: '2026-08-01T00:00:00Z', completed: null, outcome: null, status: 'running', result: 'unknown', cost: null, durationMs: 90_000, durationBreakdown: { wallClockMs: 90_000, processingMs: 45_000, idleMs: 45_000, wallClockQuality: 'heuristic', processingQuality: 'heuristic', idleQuality: 'heuristic', wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger' } },
      ], total: 2 }, isLoading: false, error: undefined,
    })
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getAllByText(/Snapshot estimate/i)).toHaveLength(2)
    expect(screen.queryByText(/Live estimate/i)).not.toBeInTheDocument()
    const descriptions = screen.getAllByLabelText('Run duration breakdown')
    expect(new Set(descriptions.map((item) => item.id)).size).toBe(2)
  })
})
