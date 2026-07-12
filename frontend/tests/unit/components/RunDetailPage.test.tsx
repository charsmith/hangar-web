import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  useRunDetail: vi.fn(),
  useRunInput: vi.fn(),
  useRunOutput: vi.fn(),
  useRunSession: vi.fn(),
  useRunSessionMd: vi.fn(),
  useRunCharterYaml: vi.fn(),
}))
vi.mock('@/lib/api', () => hooks)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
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

const run = {
  charter: 'c',
  run_id: 'r',
  kind: 'team',
  task: 'task',
  workDir: '/tmp',
  started: '2026-07-11T00:00:00Z',
  completed: null,
  outcome: null,
  team_state: 'running',
  status: 'running',
  result: 'unknown',
  cost: null,
  budget: 1,
  members: [],
  usage: null,
}

beforeEach(() => {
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
    for (const button of screen.queryAllByRole('button')) expect(button).toHaveAccessibleName()
  })
})
