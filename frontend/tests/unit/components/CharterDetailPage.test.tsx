import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharterDetail } from '@/lib/types/charter'
import type { DisplayStatus, RunResult, RunSummary } from '@/lib/types/run'

let charterData!: CharterDetail

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return { ...actual, use: () => ({ name: 'demo' }) }
})
vi.mock('@/lib/api', () => ({
  useCharterDetail: () => ({ data: charterData, isLoading: false, error: undefined }),
  useAgentDetail: () => ({ data: undefined, isLoading: false }),
}))
vi.mock('@/components/charters/DeleteCharterDialog', () => ({
  DeleteCharterDialog: () => null,
}))
vi.mock('@/components/ui/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div>{content}</div>,
}))
vi.mock('react-syntax-highlighter', () => ({
  Prism: ({ children }: { children: string }) => <pre>{children}</pre>,
}))
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ oneDark: {} }))
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}))

function summary(runId: string, status: DisplayStatus, result: RunResult, cost: number | null, liveCost?: number): RunSummary {
  return {
    charter: 'demo',
    kind: 'team',
    run_id: runId,
    task: `${runId} task`,
    started: '2026-07-11T10:00:00.000Z',
    lastActivityAt: '2026-07-11T10:05:00.000Z',
    completed: status === 'running' || status === 'starting' ? null : '2026-07-11T11:00:00.000Z',
    outcome: result === 'success' ? 'success' : result === 'failure' ? 'error' : null,
    team_state: status === 'partial' || status === 'rejected' ? undefined : status,
    status,
    result,
    cost,
    ...(liveCost === undefined ? {} : { liveCost }),
    memberCount: 1,
  }
}

function charterWithRuns(recentRuns: RunSummary[]): CharterDetail {
  return {
    name: 'demo',
    kind: 'team',
    description: 'A demo charter',
    raw: 'kind: team',
    parsed: { kind: 'team' },
    filePath: '/tmp/demo.yaml',
    recentRuns,
  }
}

async function renderPage(): Promise<void> {
  const { default: CharterDetailPage } = await import('@/app/charters/[name]/page')
  render(<CharterDetailPage params={Promise.resolve({ name: 'demo' })} />)
}

beforeEach(() => {
  charterData = charterWithRuns([])
})
afterEach(() => cleanup())

describe('CharterDetailPage recent run costs', () => {
  it('renders a starting/running recent run from liveCost instead of the missing-cost dash', async () => {
    charterData = charterWithRuns([summary('active-cost', 'running', 'unknown', null, 2.5)])
    await renderPage()
    const task = await screen.findByText('active-cost task')
    const costCell = task.closest('tr')?.querySelectorAll('td')[3]
    expect(costCell).toBeTruthy()
    const display = within(costCell as HTMLElement).getByLabelText('Live cost so far: $2.50')
    expect(display).toHaveTextContent('$2.50')
    expect(display).toHaveTextContent(/live cost so far/i)
    expect(within(costCell as HTMLElement).queryByText('—')).not.toBeInTheDocument()
  })

  it('does not discard liveCost zero before CostDisplay', async () => {
    charterData = charterWithRuns([summary('active-zero', 'running', 'unknown', null, 0)])
    await renderPage()
    const task = await screen.findByText('active-zero task')
    const costCell = task.closest('tr')?.querySelectorAll('td')[3]
    expect(costCell).toBeTruthy()
    expect(within(costCell as HTMLElement).getByText(/live —/i)).toBeInTheDocument()
    expect(within(costCell as HTMLElement).queryByText('$0.00')).not.toBeInTheDocument()
    expect(within(costCell as HTMLElement).queryByText('—')).not.toBeInTheDocument()
  })

  it('renders terminal canonical costs in the recent-runs table', async () => {
    charterData = charterWithRuns([
      summary('failed-cost', 'failed', 'failure', 1.25),
      summary('killed-cost', 'killed', 'failure', 2.75),
    ])
    await renderPage()
    expect(await screen.findByText('$1.25')).toBeInTheDocument()
    expect(screen.getByText('$2.75')).toBeInTheDocument()
  })

  it('uses snapshot estimate wording for active charter history rows instead of ticking live wording', async () => {
    const active = summary('active-duration', 'running', 'unknown', null)
    active.completed = null
    active.durationMs = 60_000
    active.durationBreakdown = {
      wallClockMs: 60_000, processingMs: 30_000, idleMs: 30_000,
      wallClockQuality: 'heuristic', processingQuality: 'heuristic', idleQuality: 'heuristic',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    charterData = charterWithRuns([active])
    await renderPage()
    expect(await screen.findByText(/Snapshot estimate/i)).toBeInTheDocument()
    expect(screen.queryByText(/Live estimate/i)).not.toBeInTheDocument()
  })
})
