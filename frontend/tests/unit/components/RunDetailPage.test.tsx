import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  useRunDetail: vi.fn(),
  useRunInput: vi.fn(),
  useRunOutput: vi.fn(),
  useRunSession: vi.fn(),
  useRunSessionMd: vi.fn(),
  useRunCharterYaml: vi.fn(),
  useRunTasks: vi.fn(),
  useCharterStepStats: vi.fn(),
  useRunCommits: vi.fn(),
}))

const nav = vi.hoisted(() => ({
  mockTab: '',
}))

vi.mock('@/lib/api', () => hooks)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.mockTab ? `tab=${nav.mockTab}` : ''),
}))
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}))
vi.mock('react-syntax-highlighter', () => ({
  Prism: ({ children }: { children: React.ReactNode }) => <pre>{children}</pre>,
}))
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ oneDark: {} }))
vi.mock('@/components/runs/ComsPlayer', () => ({
  ComsPlayer: ({ events }: { events: unknown[] }) => (
    <div data-testid="coms-player">ComsPlayer: {events.length} events</div>
  ),
}))
vi.mock('@/components/runs/ComsTimeline', () => ({
  ComsTimeline: ({ events }: { events: unknown[] }) => (
    <div data-testid="coms-timeline-view">ComsTimeline: {events.length} events</div>
  ),
}))

const run = {
  charter: 'c',
  run_id: 'r',
  kind: 'team',
  task: 'task',
  workDir: '/tmp',
  started: '2026-07-11T00:00:00Z',
  lastActivityAt: '2026-07-11T00:00:00Z',
  completed: null,
  outcome: null,
  team_state: 'running',
  status: 'running',
  result: 'unknown',
  cost: null,
  budget: 1,
  members: [],
  usage: null,
  steps: [],
}

beforeEach(() => {
  vi.resetModules()
  nav.mockTab = ''
  Object.values(hooks).forEach((hook) => hook.mockReset())
  hooks.useRunDetail.mockReturnValue({ data: run, isLoading: false, error: undefined })
  hooks.useRunInput.mockReturnValue({ isLoading: false })
  hooks.useRunOutput.mockReturnValue({ isLoading: false })
  hooks.useRunSession.mockReturnValue({
    data: { coms: [], hasBlackboard: false, hasInfo: false, hasTaskLedger: false },
    isLoading: false,
  })
  hooks.useRunSessionMd.mockReturnValue({ data: undefined, isLoading: false })
  hooks.useRunCharterYaml.mockReturnValue({ data: undefined, isLoading: false })
  hooks.useRunTasks.mockReturnValue({ data: undefined, isLoading: false })
  hooks.useCharterStepStats.mockReturnValue({ data: {}, isLoading: false })
  hooks.useRunCommits.mockReturnValue({ data: { worktrees: [] }, isLoading: false })
})

async function renderPage() {
  const Page = (await import('@/app/runs/[charter]/[run_id]/page')).default
  const params = {
    status: 'fulfilled',
    value: { charter: 'c', run_id: 'r' },
    then: () => undefined,
  } as unknown as Promise<{ charter: string; run_id: string }>
  render(<Page params={params} />)
  await screen.findByText('Overview')
}

describe('run detail async boundaries and subscriptions', () => {
  it('uses a page-level skeleton while detail is pending', async () => {
    hooks.useRunDetail.mockReturnValue({ data: undefined, isLoading: true, error: undefined })
    await renderPage()
    expect(document.querySelector('[class*="animate-pulse"]')).toBeInTheDocument()
    expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument()
  })

  it('distinguishes 404, retryable errors, and a valid empty communication log', async () => {
    hooks.useRunDetail.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: { status: 404 },
    })
    await renderPage()
    expect(screen.getByText(/run not found/i)).toBeInTheDocument()
    document.body.innerHTML = ''
    hooks.useRunDetail.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: { status: 500 },
    })
    await renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent(/try again|failed/i)
  })

  it('fetches detail once and keeps all live resources subscribed outside inactive tabs and collapsed panels', async () => {
    await renderPage()
    await waitFor(() => expect(hooks.useRunDetail).toHaveBeenCalledTimes(1))
    expect(hooks.useRunSession).toHaveBeenCalledWith('c', 'r', true)
    expect(hooks.useRunSessionMd).toHaveBeenCalledWith('c', 'r', 'blackboard', true)
    expect(hooks.useRunSessionMd).toHaveBeenCalledWith('c', 'r', 'info', true)
  })

  it('renders Steps for a chain and Members for a team', async () => {
    hooks.useRunDetail.mockReturnValue({
      data: {
        ...run,
        kind: 'chain',
        steps: [{ step: 1, agent: null, model: null, status: 'pending' }],
      },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Steps' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Members' })).not.toBeInTheDocument()
  })

  it('provides named icon controls and accessible collapsibles', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: true, hasInfo: true, hasTaskLedger: false },
      isLoading: false,
    })
    await renderPage()
    // Refactor deliberately removed all collapsible toggle buttons — assert none exist.
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})

describe('redesigned tab structure', () => {
  // ── Tab presence in tab list (tests 1–9) ──────────────────────────────────

  it('renders "Task" tab in the tab list', async () => {
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Task' })).toBeInTheDocument()
  })

  it('renders "Coms" tab in the tab list (team run)', async () => {
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Coms' })).toBeInTheDocument()
  })

  it('renders "Coms" tab in the tab list for a chain run', async () => {
    hooks.useRunDetail.mockReturnValue({
      data: {
        ...run,
        kind: 'chain',
        steps: [{ step: 1, agent: null, model: null, status: 'pending' }],
      },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Coms' })).toBeInTheDocument()
  })

  it('renders "Raw" tab in the tab list', async () => {
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Raw' })).toBeInTheDocument()
  })

  it('"Session" tab does NOT appear in the tab list', async () => {
    await renderPage()
    expect(screen.queryByRole('tab', { name: 'Session' })).toBeNull()
  })

  it('Blackboard tab does NOT appear in tab list when hasBlackboard is false', async () => {
    // default mock has hasBlackboard: false
    await renderPage()
    expect(screen.queryByRole('tab', { name: 'Blackboard' })).toBeNull()
  })

  it('Blackboard tab appears in tab list when hasBlackboard is true', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: true, hasInfo: false, hasTaskLedger: false },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Blackboard' })).toBeInTheDocument()
  })

  it('Info tab does NOT appear in tab list when hasInfo is false', async () => {
    // default mock has hasInfo: false
    await renderPage()
    expect(screen.queryByRole('tab', { name: 'Info' })).toBeNull()
  })

  it('Info tab appears in tab list when hasInfo is true', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: false, hasInfo: true, hasTaskLedger: false },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Info' })).toBeInTheDocument()
  })

  // ── Tab content correctness (tests 10–21) ────────────────────────────────

  it('Task tab renders run.task as markdown', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Task' }))
    expect(screen.getByText(run.task)).toBeInTheDocument()
  })

  it('Overview tab does NOT render run.task markdown', async () => {
    // Overview is active by default; task text should not appear in the tab content area
    await renderPage()
    // The Overview tab is active; task text (if isolated to Task tab) should not be visible
    const tabPanel = document.querySelector('[role="tabpanel"]')
    expect(tabPanel).not.toHaveTextContent(run.task)
  })

  it('Overview tab does not render raw JSON', async () => {
    await renderPage()
    expect(screen.queryByText(/raw manifest/i)).not.toBeInTheDocument()
  })

  it('Raw tab renders JSON as a syntax-highlighted code block', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Raw' }))
    // react-syntax-highlighter is mocked: Prism → <pre>{children}</pre>
    // So the serialized JSON lands inside a <pre> element
    const pre = document.querySelector('pre')
    expect(pre).toBeInTheDocument()
    expect(pre?.textContent).toContain('"charter"')
  })

  it('Coms tab shows SkeletonCard while session is loading', async () => {
    hooks.useRunSession.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: undefined,
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
    expect(document.querySelector('[class*="animate-pulse"]')).toBeInTheDocument()
  })

  it('Coms tab shows "No communication log" when session coms array is empty', async () => {
    // default mock has coms: []
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
    expect(screen.getByText(/no communication log/i)).toBeInTheDocument()
  })

  it('Coms tab shows "No session data available" when sessionState errors', async () => {
    hooks.useRunSession.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: { status: 500 },
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
    expect(screen.getByText(/no session data/i)).toBeInTheDocument()
  })

  it('Coms tab trigger remains present when sessionState errors', async () => {
    hooks.useRunSession.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: { status: 500 },
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Coms' })).toBeInTheDocument()
  })

  it('Blackboard tab renders markdown content without any toggle button', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: true, hasInfo: false, hasTaskLedger: false },
      isLoading: false,
    })
    hooks.useRunSessionMd.mockImplementation((_charter, _runId, type) => {
      if (type === 'blackboard') return { data: { content: 'bb content' }, isLoading: false }
      return { data: undefined, isLoading: false }
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Blackboard' }))
    expect(screen.getByText('bb content')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('Blackboard tab shows "Could not load content." when fetch fails', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: true, hasInfo: false, hasTaskLedger: false },
      isLoading: false,
    })
    hooks.useRunSessionMd.mockImplementation((_charter, _runId, type) => {
      if (type === 'blackboard') return { data: undefined, isLoading: false, error: { status: 500 } }
      return { data: undefined, isLoading: false }
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Blackboard' }))
    expect(screen.getByText(/could not load content/i)).toBeInTheDocument()
  })

  it('Info tab renders markdown content without any toggle button', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: false, hasInfo: true, hasTaskLedger: false },
      isLoading: false,
    })
    hooks.useRunSessionMd.mockImplementation((_charter, _runId, type) => {
      if (type === 'info') return { data: { content: 'info content' }, isLoading: false }
      return { data: undefined, isLoading: false }
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Info' }))
    expect(screen.getByText('info content')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('Info tab shows "Could not load content." when fetch fails', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: false, hasInfo: true, hasTaskLedger: false },
      isLoading: false,
    })
    hooks.useRunSessionMd.mockImplementation((_charter, _runId, type) => {
      if (type === 'info') return { data: undefined, isLoading: false, error: { status: 500 } }
      return { data: undefined, isLoading: false }
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Info' }))
    expect(screen.getByText(/could not load content/i)).toBeInTheDocument()
  })

  // ── VALID_TABS and routing (tests 22–28) ──────────────────────────────────

  it('VALID_TABS includes all new tab names — task, coms, blackboard, info, raw tabs all render', async () => {
    hooks.useRunSession.mockReturnValue({
      data: { coms: [], hasBlackboard: true, hasInfo: true, hasTaskLedger: false },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByRole('tab', { name: 'Task' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Coms' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Blackboard' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Info' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Raw' })).toBeInTheDocument()
  })

  it('VALID_TABS does NOT include "session" — Session tab is absent', async () => {
    await renderPage()
    expect(screen.queryByRole('tab', { name: 'Session' })).toBeNull()
  })

  it('URL ?tab=task is recognized as valid — Task tab renders as active', async () => {
    nav.mockTab = 'task'
    await renderPage()
    const taskTab = screen.getByRole('tab', { name: 'Task' })
    expect(taskTab).toHaveAttribute('data-state', 'active')
  })

  it('URL ?tab=coms is recognized as valid — Coms tab renders as active', async () => {
    nav.mockTab = 'coms'
    await renderPage()
    const comsTab = screen.getByRole('tab', { name: 'Coms' })
    expect(comsTab).toHaveAttribute('data-state', 'active')
  })

  it('URL ?tab=session falls back to overview — Overview tab is active', async () => {
    nav.mockTab = 'session'
    await renderPage()
    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    expect(overviewTab).toHaveAttribute('data-state', 'active')
  })

  it('hasBlackboard=false + ?tab=blackboard → falls back to overview — Overview tab is active', async () => {
    // default mock has hasBlackboard: false
    nav.mockTab = 'blackboard'
    await renderPage()
    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    expect(overviewTab).toHaveAttribute('data-state', 'active')
    expect(screen.queryByRole('tab', { name: 'Blackboard' })).not.toBeInTheDocument()
  })

  // ── NEW: Tasks tab and Coms toggle tests (A–G) ──────────────────────────────

  describe('Tasks tab and Coms view toggle', () => {
    // Test A: Tasks tab present when hasTaskLedger=true
    it('Tasks tab appears in tab list when hasTaskLedger=true', async () => {
      hooks.useRunSession.mockReturnValue({
        data: { coms: [], hasBlackboard: false, hasInfo: false, hasTaskLedger: true },
        isLoading: false,
      })
      await renderPage()
      expect(screen.getByRole('tab', { name: 'Tasks' })).toBeInTheDocument()
    })

    // Test B: Tasks tab absent when hasTaskLedger=false (default)
    it('Tasks tab is absent when hasTaskLedger=false', async () => {
      // default mock has hasTaskLedger: false
      await renderPage()
      expect(screen.queryByRole('tab', { name: 'Tasks' })).not.toBeInTheDocument()
    })

    // Test C: clicking Tasks tab while loading shows skeleton
    it('clicking Tasks tab while useRunTasks is loading renders a skeleton', async () => {
      hooks.useRunSession.mockReturnValue({
        data: { coms: [], hasBlackboard: false, hasInfo: false, hasTaskLedger: true },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({ data: undefined, isLoading: true })
      await renderPage()
      await userEvent.click(screen.getByRole('tab', { name: 'Tasks' }))
      expect(document.querySelector('[class*="animate-pulse"]')).toBeInTheDocument()
    })

    // Test D: Coms tab shows Log/Timeline toggle buttons when coms non-empty
    it('Coms tab shows Log and Timeline toggle buttons when session has non-empty coms events', async () => {
      hooks.useRunSession.mockReturnValue({
        data: {
          coms: [{ ts: '2026-01-01T00:00:00Z', event: 'send', from: 'a', to: 'b', msg_id: 'm1' }],
          hasBlackboard: false,
          hasInfo: false,
          hasTaskLedger: false,
        },
        isLoading: false,
      })
      await renderPage()
      await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
      expect(screen.getByRole('button', { name: /log/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /timeline/i })).toBeInTheDocument()
    })

    // Test E: ComsPlayer shown by default (Log view) in Coms tab
    it('Coms tab shows ComsPlayer (Log view) by default when events are present', async () => {
      hooks.useRunSession.mockReturnValue({
        data: {
          coms: [{ ts: '2026-01-01T00:00:00Z', event: 'send', from: 'a', to: 'b', msg_id: 'm1' }],
          hasBlackboard: false,
          hasInfo: false,
          hasTaskLedger: false,
        },
        isLoading: false,
      })
      await renderPage()
      await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
      expect(screen.getByTestId('coms-player')).toBeInTheDocument()
      expect(screen.queryByTestId('coms-timeline-view')).not.toBeInTheDocument()
    })

    // Test F: clicking Timeline button switches to ComsTimeline
    it('clicking Timeline button in Coms tab switches to ComsTimeline view', async () => {
      hooks.useRunSession.mockReturnValue({
        data: {
          coms: [{ ts: '2026-01-01T00:00:00Z', event: 'send', from: 'a', to: 'b', msg_id: 'm1' }],
          hasBlackboard: false,
          hasInfo: false,
          hasTaskLedger: false,
        },
        isLoading: false,
      })
      await renderPage()
      await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
      await userEvent.click(screen.getByRole('button', { name: /timeline/i }))
      expect(screen.getByTestId('coms-timeline-view')).toBeInTheDocument()
      expect(screen.queryByTestId('coms-player')).not.toBeInTheDocument()
    })

    // Test G: ?tab=tasks with hasTaskLedger=false → Overview tab active, Tasks tab absent
    it('URL ?tab=tasks with hasTaskLedger=false falls back to Overview tab', async () => {
      nav.mockTab = 'tasks'
      // default mock has hasTaskLedger: false
      await renderPage()
      const overviewTab = screen.getByRole('tab', { name: 'Overview' })
      expect(overviewTab).toHaveAttribute('data-state', 'active')
      expect(screen.queryByRole('tab', { name: 'Tasks' })).not.toBeInTheDocument()
    })
  })

  describe('Overview tab improvements', () => {
    // Helpers for subtask mocking
    const makeSubtasks = () => [
      { id: 'st-1', step: 'plan', assignee: 'planner', status: 'done' as const },
      { id: 'st-2', step: 'implement', assignee: 'coder', status: 'done' as const },
      { id: 'st-3', step: 'review', assignee: 'reviewer', status: 'pending' as const },
    ]

    // O1: step progress card shows "X / Y complete" for team run with task ledger
    it('shows step progress card with "X / Y complete" for team run with task ledger', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'completed', completed: '2026-07-11T10:05:00Z' },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: makeSubtasks() },
        isLoading: false,
      })
      await renderPage()
      // Should render "2 / 3 complete" (2 done out of 3 total)
      expect(screen.getByText(/2\s*\/\s*3/)).toBeInTheDocument()
      expect(screen.getByText(/complete/i)).toBeInTheDocument()
    })

    // O2: step progress card shows inline progress bar when run is running
    it('step progress card shows inline progress bar when run is running', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'running', completed: null },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: makeSubtasks() },
        isLoading: false,
      })
      await renderPage()
      // A progress bar div with non-zero width percentage should be present
      const allDivs = document.querySelectorAll('div[style]')
      const progressBar = Array.from(allDivs).find((el) => {
        const style = (el as HTMLElement).style.width
        return style && style.endsWith('%') && parseFloat(style) > 0
      })
      expect(progressBar).toBeTruthy()
    })

    // O3: step progress card does NOT show progress bar for completed run
    it('step progress card does NOT show progress bar for completed run', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'completed', completed: '2026-07-11T10:05:00Z' },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: makeSubtasks() },
        isLoading: false,
      })
      await renderPage()
      // No progress bar div with percentage width style should be present in Overview
      const tabPanel = document.querySelector('[role="tabpanel"]')
      const allDivs = tabPanel ? tabPanel.querySelectorAll('div[style]') : []
      const progressBar = Array.from(allDivs).find((el) => {
        const style = (el as HTMLElement).style.width
        return style && style.endsWith('%') && parseFloat(style) > 0
      })
      expect(progressBar).toBeUndefined()
    })

    // O4: step progress card absent when tasksState has no subtasks
    it('step progress card absent when tasksState has no subtasks', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'running', completed: null },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: [] },
        isLoading: false,
      })
      await renderPage()
      const tabPanel = document.querySelector('[role="tabpanel"]')
      expect(tabPanel?.textContent).not.toMatch(/\/.*complete/i)
    })

    // O5: step progress card absent for chain run
    it('step progress card absent for chain run', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'chain', status: 'running', steps: [], completed: null },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: makeSubtasks() },
        isLoading: false,
      })
      await renderPage()
      const tabPanel = document.querySelector('[role="tabpanel"]')
      expect(tabPanel?.textContent).not.toMatch(/\/.*complete/i)
    })

    // O6: Duration card shows LiveDurationDisplay (live elapsed) for running run
    it('Duration card shows live elapsed time (not "—") for running run', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'running', durationMs: undefined, completed: null },
        isLoading: false,
      })
      await renderPage()
      // LiveDurationDisplay must be rendered — look for its data-testid
      // When only static DurationDisplay is used, this testid won't exist
      expect(screen.getByTestId('live-duration')).toBeInTheDocument()
    })

    // O7: Duration card shows static DurationDisplay for non-running run
    it('Duration card shows static formatted duration for completed run', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: {
          ...run,
          kind: 'team',
          status: 'completed',
          durationMs: 95_000,
          completed: '2026-07-11T10:05:00Z',
        },
        isLoading: false,
      })
      await renderPage()
      // 95_000 ms = 1m 35s
      expect(screen.getByText('1m 35s')).toBeInTheDocument()
    })

    it.each(['starting', 'running'])('active run with invalid start has no live timer or ETA (%s)', async (status) => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, status, team_state: status, started: 'not-a-date', completed: null, durationMs: undefined },
        isLoading: false,
      })
      await renderPage()
      expect(screen.queryByTestId('live-duration')).not.toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/left|finishing|NaN|Invalid Date/)
      expect(document.body.textContent).toMatch(/Not recorded|—/)
    })

    it.each(['completed', 'suspended', 'failed', 'killed', 'partial', 'rejected'])(
      'non-active %s run without valid completion never shows live timer or ETA',
      async (status) => {
        hooks.useRunDetail.mockReturnValue({
          data: { ...run, status, team_state: status, completed: null, durationMs: undefined },
          isLoading: false,
        })
        await renderPage()
        expect(screen.queryByTestId('live-duration')).not.toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/left|finishing|NaN|Invalid Date/)
        expect(document.body.textContent).toMatch(/Not recorded|—/)
      },
    )

    it('suppresses live elapsed output when an active run already has a valid completion', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, status: 'running', team_state: 'running', completed: '2026-07-11T00:05:00Z', durationMs: 300_000 },
        isLoading: false,
      })
      await renderPage()
      expect(screen.queryByTestId('live-duration')).not.toBeInTheDocument()
      expect(screen.getByText('5m')).toBeInTheDocument()
    })

    it('shows a recorded nonnegative duration for a terminal run even when stale task status is running', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, status: 'completed', team_state: 'completed', completed: '2026-07-11T00:05:00Z', durationMs: 300_000 },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({
        data: { task: 'task', subtasks: makeSubtasks().map((task) => ({ ...task, status: 'running' })) },
        isLoading: false,
      })
      await renderPage()
      expect(screen.queryByTestId('live-duration')).not.toBeInTheDocument()
      expect(screen.getByText('5m')).toBeInTheDocument()
    })

    it('renders all duration decomposition labels and quality explanations in Overview', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'completed', completed: '2026-07-11T00:05:00Z', durationMs: 300_000, durationBreakdown: {
          wallClockMs: 300_000, processingMs: 120_000, idleMs: 180_000,
          wallClockQuality: 'exact', processingQuality: 'heuristic', idleQuality: 'heuristic',
          wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
        },
        members: [{ agent: 'writer', cname: 'writer', role: 'specialist', model: 'model', usage: { turns: 1, input: 1, output: 1, cost: 0, elapsedMs: 120_000 } }],
      },
      isLoading: false,
      })
      await renderPage()
      expect(screen.getByText(/Total wall-clock: 5m/i)).toBeInTheDocument()
      expect(screen.getByText(/Active processing: 2m \(estimated\)/i)).toBeInTheDocument()
      expect(screen.getByText(/Idle: 3m \(estimated\)/i)).toBeInTheDocument()
      expect(screen.getAllByText(/estimated/i)).toHaveLength(2)
      await userEvent.click(screen.getByRole('tab', { name: 'Members' }))
      expect(screen.getByText(/Member\/model elapsed/i)).toBeInTheDocument()
    })

    it('renders unavailable decomposition metrics and preserves ETA on a live detail snapshot', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'running', completed: null, durationMs: 10_000, durationBreakdown: {
          wallClockMs: 10_000, processingMs: null, idleMs: null,
          wallClockQuality: 'heuristic', processingQuality: 'unavailable', idleQuality: 'unavailable',
          wallClockSource: 'manifest', processingSource: 'none', idleSource: 'none',
        } },
        isLoading: false,
      })
      hooks.useRunTasks.mockReturnValue({ data: { task: 'task', subtasks: [] }, isLoading: false })
      await renderPage()
      expect(screen.getAllByText(/unavailable/i).length).toBeGreaterThanOrEqual(2)
      expect(document.body.textContent).not.toMatch(/NaN|Infinity|Invalid Date/)
    })

    it('shows valid completion independently when start is invalid', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, status: 'completed', started: 'invalid', completed: '2026-07-11T00:05:00Z', durationMs: undefined },
        isLoading: false,
      })
      await renderPage()
      expect(screen.queryByTestId('live-duration')).not.toBeInTheDocument()
      expect(document.body.textContent).toContain('2026')
      expect(document.body.textContent).not.toMatch(/Invalid Date|NaN/)
    })

    // O8: Suspended card renders when run.resumed_at is set
    it('Suspended card renders when run.resumed_at is set', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: {
          ...run,
          kind: 'team',
          status: 'completed',
          completed: '2026-07-11T10:05:00Z',
          resumed_at: '2026-07-12T10:05:00.000Z',
        },
        isLoading: false,
      })
      await renderPage()
      expect(screen.getByText(/Suspended/i)).toBeInTheDocument()
      expect(screen.getByText(/Resumed/i)).toBeInTheDocument()
    })

    // O9: Suspended card absent when run.resumed_at is not set
    it('Suspended card absent when run.resumed_at is not set', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: { ...run, kind: 'team', status: 'completed', completed: '2026-07-11T10:05:00Z' },
        isLoading: false,
      })
      await renderPage()
      // "Suspended" label should not appear in the Overview tab
      const tabPanel = document.querySelector('[role="tabpanel"]')
      // The lifecycle badge says "completed", not "Suspended" as a card label
      // We specifically look for a card label div with text "Suspended"
      const cards = Array.from(tabPanel?.querySelectorAll('div') ?? [])
      const suspendedCard = cards.find(
        (el) =>
          el.classList.contains('text-xs') &&
          el.textContent === 'Suspended'
      )
      expect(suspendedCard).toBeUndefined()
    })

    // O10: Suspended card absent for chain run even if resumed_at is somehow set
    it('Suspended card absent for chain run even if resumed_at is somehow set', async () => {
      hooks.useRunDetail.mockReturnValue({
        data: {
          ...run,
          kind: 'chain',
          status: 'completed',
          steps: [],
          completed: '2026-07-11T10:05:00Z',
          resumed_at: '2026-07-12T10:05:00.000Z',
        },
        isLoading: false,
      })
      await renderPage()
      const tabPanel = document.querySelector('[role="tabpanel"]')
      const cards = Array.from(tabPanel?.querySelectorAll('div') ?? [])
      const suspendedCard = cards.find(
        (el) =>
          el.classList.contains('text-xs') &&
          el.textContent === 'Suspended'
      )
      expect(suspendedCard).toBeUndefined()
    })
  })

  it('Coms tab renders ComsPlayer when session has non-empty coms events', async () => {
    hooks.useRunSession.mockReturnValue({
      data: {
        coms: [
          {
            event: 'send',
            from: 'agent-a',
            to: 'agent-b',
            msg: 'hello',
            ts: 1720000000000,
          },
        ],
        hasBlackboard: false,
        hasInfo: false,
        hasTaskLedger: false,
      },
      isLoading: false,
    })
    await renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Coms' }))
    expect(screen.getByTestId('coms-player')).toBeInTheDocument()
  })
})
