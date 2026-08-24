import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  useRuns: vi.fn(),
  useCharters: vi.fn(),
  useProjects: vi.fn(),
}))
vi.mock('@/lib/api', () => hooks)
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a>,
}))

let search = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useSearchParams: () => search,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

function run(overrides: Record<string, unknown> = {}) {
  return {
    charter: 'c', run_id: 'r1', kind: 'team', task: 'do work', started: '2026-08-01T00:00:00Z',
    lastActivityAt: '2026-08-01T00:00:00Z', completed: null, outcome: null,
    status: 'completed', result: 'success', cost: 1, ...overrides,
  }
}

beforeEach(() => {
  vi.resetModules()
  search = new URLSearchParams()
  hooks.useRuns.mockReset().mockReturnValue({ data: { items: [run()], total: 1 }, isLoading: false, error: undefined })
  hooks.useCharters.mockReset().mockReturnValue({ data: { items: [] }, isLoading: false })
  hooks.useProjects.mockReset().mockReturnValue({ data: { items: [], total: 0, page: 1, page_size: 20 }, isLoading: false, error: undefined })
})

describe('Runs project filtering UI', () => {
  it('initializes named project and page from URL search params while preserving accessible filter controls', async () => {
    search = new URLSearchParams('project=alpha&charter=c&status=running&search=needle&page=3')
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    render(<RunsPageContent />)
    expect(hooks.useRuns).toHaveBeenCalledWith(expect.objectContaining({ project: 'alpha', charter: 'c', status: 'running', search: 'needle', page: 3 }))
    expect(screen.getByRole('heading', { name: /runs/i })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /project/i })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /project/i })).toBeInTheDocument()
  })

  it('initializes the reserved URL value as an unassigned null filter, not a named null project', async () => {
    search = new URLSearchParams('project=__none__')
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    render(<RunsPageContent />)
    expect(hooks.useRuns).toHaveBeenCalledWith(expect.objectContaining({ project: null }))
    expect(hooks.useRuns).not.toHaveBeenCalledWith(expect.objectContaining({ project: 'null' }))
  })

  it('accepts an exact free-form project value, supports Unassigned, and resets page on filter changes', async () => {
    search = new URLSearchParams('page=4')
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    render(<RunsPageContent />)
    const project = screen.getByRole('textbox', { name: /project/i })
    expect(project.tagName).toBe('INPUT')
    fireEvent.change(project, { target: { value: 'a project with more than a finite option list' } })
    expect(hooks.useRuns).toHaveBeenLastCalledWith(expect.objectContaining({
      project: 'a project with more than a finite option list', page: 1,
    }))
    const unassigned = screen.getByRole('option', { name: /unassigned/i })
    expect(unassigned).toBeInTheDocument()
  })

  it('distinguishes loading, API error, and an empty successful result', async () => {
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    hooks.useRuns.mockReturnValueOnce({ data: undefined, isLoading: true, error: undefined })
    const { unmount } = render(<RunsPageContent />)
    expect(screen.getByText(/loading runs/i)).toBeInTheDocument()
    unmount()
    hooks.useRuns.mockReturnValueOnce({ data: undefined, isLoading: false, error: new Error('boom') })
    render(<RunsPageContent />)
    expect(screen.getByRole('alert')).toHaveTextContent(/failed|error/i)
    unmount()
    hooks.useRuns.mockReturnValueOnce({ data: { items: [], total: 0 }, isLoading: false, error: undefined })
    render(<RunsPageContent />)
    expect(screen.getByText(/no runs/i)).toBeInTheDocument()
  })
})

describe('Projects page cards and pagination', () => {
  it('renders loading skeletons, error state, empty state, cards, and total-aware pagination', async () => {
    const { default: ProjectsPage } = await import('@/app/projects/page')
    hooks.useProjects.mockReturnValueOnce({ data: undefined, isLoading: true, error: undefined })
    const { unmount } = render(<ProjectsPage />)
    expect(screen.getByLabelText('Loading projects')).toBeInTheDocument()
    unmount()
    hooks.useProjects.mockReturnValueOnce({ data: undefined, isLoading: false, error: new Error('boom') })
    const errorState = render(<ProjectsPage />)
    expect(screen.getByRole('alert')).toHaveTextContent(/failed|error/i)
    errorState.unmount()
    hooks.useProjects.mockReturnValueOnce({ data: { items: [], total: 0 }, isLoading: false, error: undefined })
    const emptyState = render(<ProjectsPage />)
    expect(screen.getByText(/no projects/i)).toBeInTheDocument()
    emptyState.unmount()
    hooks.useProjects.mockReturnValueOnce({
      data: { items: [
        { project: 'alpha', runCount: 25, activeRuns: 2, successRate: 80, totalCost: 12.345, lastRun: '2026-08-01T00:00:00.000Z' },
        { project: null, runCount: 1, activeRuns: 0, successRate: 0, totalCost: 0 },
      ], total: 26, page: 1, page_size: 20 }, isLoading: false, error: undefined,
    })
    render(<ProjectsPage />)
    expect(screen.getByRole('heading', { name: /projects/i })).toBeInTheDocument()
    expect(screen.getByText('alpha')).toBeInTheDocument()
    expect(screen.getByText('Unassigned')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /alpha/i })).toHaveAttribute('href', expect.stringContaining('project=alpha'))
    expect(screen.getByRole('button', { name: /next/i })).toBeEnabled()
    expect(screen.getByText(/26 projects/i)).toBeInTheDocument()
  })

  it("renders each project's formatted total cost without a breakdown", async () => {
    const { default: ProjectsPage } = await import('@/app/projects/page')
    hooks.useProjects.mockReturnValueOnce({
      data: {
        items: [
          { project: 'costed', runCount: 2, activeRuns: 1, successRate: 50, totalCost: 12.345 },
          { project: 'free', runCount: 1, activeRuns: 0, successRate: 100, totalCost: 0 },
        ],
        total: 2,
        page: 1,
        page_size: 20,
      },
      isLoading: false,
      error: undefined,
    })

    render(<ProjectsPage />)

    expect(screen.getByText('$12.35 total cost')).toBeInTheDocument()
    expect(screen.getByText('$0.00 total cost')).toBeInTheDocument()
    expect(screen.queryByText(/cost breakdown/i)).not.toBeInTheDocument()
  })
})
