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
})
