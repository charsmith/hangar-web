import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  useRunDetail: vi.fn(), useRunCommits: vi.fn(), useRunInput: vi.fn(), useRunOutput: vi.fn(),
  useRunSession: vi.fn(), useRunSessionMd: vi.fn(), useRunCharterYaml: vi.fn(), useRunTasks: vi.fn(),
  useCharterStepStats: vi.fn(), useRunAgents: vi.fn(), useCommitDetail: vi.fn(),
}))
vi.mock('@/lib/api', () => hooks)
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }))
vi.mock('@/components/runs/ComsPlayer', () => ({ ComsPlayer: () => <div /> }))
vi.mock('@/components/runs/ComsTimeline', () => ({ ComsTimeline: () => <div /> }))
vi.mock('react-syntax-highlighter', () => ({ Prism: ({ children }: { children: React.ReactNode }) => <pre>{children}</pre> }))
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ oneDark: {} }))
const run = { charter: 'c', run_id: 'r', kind: 'team', task: 'x', workDir: '/tmp', started: '2026-01-01', completed: null, status: 'running', team_state: 'running', outcome: null, result: 'unknown', members: [], steps: [] }
const idle = { data: undefined, isLoading: false }
beforeEach(() => {
  vi.resetModules(); Object.values(hooks).forEach((h) => h.mockReset())
  hooks.useRunDetail.mockReturnValue({ data: run, isLoading: false }); hooks.useRunCommits.mockReturnValue({ data: { worktrees: [] }, isLoading: false }); hooks.useCommitDetail.mockReturnValue({ data: undefined, isLoading: false })
  hooks.useRunInput.mockReturnValue(idle); hooks.useRunOutput.mockReturnValue(idle); hooks.useRunSession.mockReturnValue({ data: { coms: [] }, isLoading: false }); hooks.useRunSessionMd.mockReturnValue(idle); hooks.useRunCharterYaml.mockReturnValue(idle); hooks.useRunTasks.mockReturnValue(idle); hooks.useCharterStepStats.mockReturnValue({ data: {}, isLoading: false }); hooks.useRunAgents.mockReturnValue({ data: [], isLoading: false })
})
async function page() { const Page = (await import('@/app/runs/[charter]/[run_id]/page')).default; const params = { status: 'fulfilled', value: { charter: 'c', run_id: 'r' }, then: () => undefined } as unknown as Promise<{ charter: string; run_id: string }>; render(<Page params={params} />); await screen.findByRole('tab', { name: /overview/i }) }
describe('run detail commits tab and polling', () => {
  it('adds a Commits tab while retaining existing tabs and passes active status to the commits hook', async () => { await page(); expect(screen.getByRole('tab', { name: /commits/i })).toBeInTheDocument(); expect(screen.getByRole('tab', { name: /overview/i })).toBeInTheDocument(); expect(hooks.useRunCommits).toHaveBeenCalledWith('c', 'r', true, { page: 1, page_size: 25 }) })
  it('stops active commits polling after terminal status', async () => { hooks.useRunDetail.mockReturnValue({ data: { ...run, status: 'completed' }, isLoading: false }); await page(); expect(hooks.useRunCommits).toHaveBeenCalledWith('c', 'r', false, { page: 1, page_size: 25 }) })
  it('treats a running record with a valid completion timestamp as terminal for every per-run subscription', async () => {
    hooks.useRunDetail.mockReturnValue({ data: { ...run, status: 'running', completed: '2026-07-11T01:00:00Z' }, isLoading: false })
    await page()
    expect(hooks.useRunCommits).toHaveBeenCalledWith('c', 'r', false, { page: 1, page_size: 25 })
    expect(hooks.useRunInput).toHaveBeenCalledWith('c', 'r', false)
    expect(hooks.useRunOutput).toHaveBeenCalledWith('c', 'r', false)
    expect(hooks.useRunCharterYaml).toHaveBeenCalledWith('c', 'r', false)
    expect(hooks.useRunSession).toHaveBeenCalledWith('c', 'r', false)
    expect(hooks.useRunSessionMd).toHaveBeenCalledWith('c', 'r', 'blackboard', false)
    expect(hooks.useRunSessionMd).toHaveBeenCalledWith('c', 'r', 'info', false)
    expect(hooks.useRunTasks).toHaveBeenCalledWith('c', 'r', false)
    expect(hooks.useRunAgents).toHaveBeenCalledWith('c', 'r', false)
  })
  it('falls back to Overview for an invalid tab URL', async () => { vi.doMock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams('tab=not-a-tab') })); await page(); expect(screen.getByRole('tabpanel')).toBeInTheDocument() })
  it('requests detail only for a selected full hash and preserves the commits list', async () => {
    vi.doMock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams('tab=commits&commit=' + 'a'.repeat(40) + '&worktree=0') }))
    await page()
    expect(hooks.useCommitDetail).toHaveBeenCalledWith('c', 'r', 'a'.repeat(40), 0)
    expect(screen.getByRole('tab', { name: /commits/i })).toBeInTheDocument()
  })
})
