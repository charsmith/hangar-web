import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommitDetailViewer } from '@/components/runs/CommitDetailViewer'
import type { CommitDetailEnvelope } from '@/lib/types/commits'

const sha = 'a'.repeat(40)
const detail = (overrides: Record<string, unknown> = {}): CommitDetailEnvelope => ({
  state: 'ok', source: 'live', charter: 'c', run_id: 'r', worktreeIndex: 0, worktreePath: '/repo',
  header: { sha, shortSha: sha.slice(0, 8), subject: 'Improve parser', message: 'Improve parser\n\nMore detail', provenance: 'merged', status: 'modified', authorName: 'Ada', authorEmail: 'ada@example.com', authoredAt: '2024-01-02T03:04:05Z', committerName: 'Bob', committerEmail: 'bob@example.com', committedAt: '2024-01-03T03:04:05Z' },
  summary: { filesChanged: 2, additions: 2, deletions: 1, binaryFiles: 0, renamedFiles: 1 },
  files: [{ file: { path: 'new.ts', oldPath: 'old.ts', status: 'renamed', additions: 2, deletions: 1, binary: false }, lines: [
    { kind: 'hunk', text: '@@ -10,2 +10,3 @@' }, { kind: 'context', text: 'same', oldLine: 10, newLine: 10 }, { kind: 'deletion', text: 'gone', oldLine: 11 }, { kind: 'addition', text: 'new', newLine: 11 },
  ] }, { file: { path: 'image.png', status: 'binary', additions: 0, deletions: 0, binary: true }, lines: [], diffText: 'Binary files differ' }],
  uncommittedChanges: [{ path: 'scratch.ts', status: 'M' }], ...overrides,
})
const renderDetail = (envelope = detail()) => render(<CommitDetailViewer detail={envelope} isLoading={false} onBack={vi.fn()} />)

describe('GitHub-like commit detail viewer', () => {
  it('renders loading and errors accessibly', () => {
    const { rerender } = render(<CommitDetailViewer isLoading detail={undefined} onBack={vi.fn()} />)
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    rerender(<CommitDetailViewer isLoading={false} error={new Error('failed')} onBack={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/failed|unable/i)
  })
  it('shows the server-provided 503 explanation instead of replacing it with a generic error', () => {
    const error = Object.assign(new Error('Diff unavailable: retained worktree was removed'), { status: 503 })
    render(<CommitDetailViewer isLoading={false} error={error} onBack={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Diff unavailable: retained worktree was removed')
  })
  it('renders full header metadata, provenance, status, aggregate counts and uncommitted section', () => {
    renderDetail()
    expect(document.body).toHaveTextContent(sha); expect(document.body).toHaveTextContent(sha.slice(0, 8))
    expect(screen.getByText('Improve parser')).toBeInTheDocument(); expect(screen.getByText(/More detail/)).toBeInTheDocument()
    for (const text of ['merged', 'modified', 'Ada', 'ada@example.com', 'Bob', 'bob@example.com', '2024-01-02', '2024-01-03', '2 additions', '1 deletion', '2 files']) expect(screen.getByText(new RegExp(text, 'i'))).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /uncommitted/i })).toBeInTheDocument(); expect(screen.getByText(/scratch\.ts/)).toBeInTheDocument()
  })
  it('renders every file as collapsed native disclosure and toggles with click and keyboard', () => {
    renderDetail(); const summaries = screen.getAllByText('new.ts', { exact: false })
    const summary = summaries.find((node) => node.tagName.toLowerCase() === 'summary')!
    const disclosure = summary.closest('details')!
    expect(disclosure).not.toHaveAttribute('open'); expect(screen.getByText('old.ts', { exact: false })).toBeInTheDocument()
    fireEvent.click(summary); expect(disclosure).toHaveAttribute('open')
    fireEvent.keyDown(summary, { key: 'Enter' }); fireEvent.keyDown(summary, { key: ' ' }); expect(screen.getAllByRole('button').length).toBeGreaterThan(0)
    expect(screen.getByText(/image\.png/)).toBeInTheDocument(); expect(screen.getAllByText(/binary/i).length).toBeGreaterThan(0)
  })
  it('renders old/new numbers with blank opposite columns and visible prefixes', () => {
    renderDetail()
    expect(screen.getByText('same').parentElement).toHaveTextContent('10')
    const deletion = screen.getByText('gone').parentElement!; expect(deletion).toHaveTextContent('11'); expect(deletion).not.toHaveTextContent(/new-line-number-11/)
    const addition = screen.getByText('new').parentElement!; expect(addition).toHaveTextContent('11'); expect(addition).not.toHaveTextContent(/old-line-number-11/)
    expect(addition).toHaveTextContent('+'); expect(deletion).toHaveTextContent('-'); expect(screen.getByText('same').parentElement).toHaveTextContent(' ')
  })
  it('renders hunk headers without line numbers and uses semantic addition/deletion styling', () => {
    renderDetail(); const hunk = screen.getByText('@@ -10,2 +10,3 @@'); expect(hunk).toHaveAttribute('role', 'separator')
    expect(hunk).toHaveTextContent('@@ -10,2 +10,3 @@')
    expect(screen.getByText('new').parentElement).toHaveClass(/green|addition/); expect(screen.getByText('gone').parentElement).toHaveClass(/red|deletion/)
  })
  it.each([
    ['persisted-only', /diff unavailable|persisted/i], ['worktree-unavailable', /unavailable/i], ['missing-commit', /not found|missing/i],
  ] as const)('renders explicit %s state instead of claiming a diff', (state, message) => {
    renderDetail({ state, source: state === 'persisted-only' ? 'persisted' : 'none', message: `This is ${state}` } as CommitDetailEnvelope)
    expect(screen.getByText(message)).toBeInTheDocument()
  })
  it('renders empty commit state and null metadata without placeholder fabrication', () => {
    renderDetail({ state: 'empty', source: 'live', summary: { filesChanged: 0, additions: 0, deletions: 0, binaryFiles: 0, renamedFiles: 0 }, files: [], uncommittedChanges: [], header: { ...detail().header, authorName: null, authorEmail: null, authoredAt: null, committerName: null, committerEmail: null, committedAt: null } } as CommitDetailEnvelope)
    expect(screen.getByText(/no files|empty/i)).toBeInTheDocument(); expect(screen.queryByText(/undefined|null@example/)).not.toBeInTheDocument()
  })
  it('provides a back control that invokes the callback', () => { const onBack = vi.fn(); render(<CommitDetailViewer detail={detail()} isLoading={false} onBack={onBack} />); fireEvent.click(screen.getByRole('button', { name: /back/i })); expect(onBack).toHaveBeenCalledOnce() })

  it('renders a safe unavailable detail from an ApiError body without leaking raw JSON or rejected paths', () => {
    const rejectedPath = '/secret/untrusted/worktree'
    const body = {
      state: 'worktree-unavailable', source: 'none', inspectionSource: 'persisted',
      message: 'The retained worktree is unavailable.', charter: 'c', run_id: 'r', worktreeIndex: 2,
      worktreePath: null, repoDir: null, path: rejectedPath,
      worktreePathDiagnostic: 'missing',
      pathDiagnostics: { path: { value: null, reason: 'untrusted' }, worktreePath: { value: null, reason: 'missing' }, repoDir: { value: null, reason: 'untrusted' } },
      header: { ...detail().header, subject: 'Unavailable subject', provenance: 'branch' },
    }
    const error = Object.assign(new Error('request failed'), { status: 503, body })
    const onBack = vi.fn()
    render(<CommitDetailViewer isLoading={false} error={error} onBack={onBack} />)
    expect(screen.getByRole('heading', { name: /diff unavailable/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument()
    expect(screen.getByText(sha)).toBeInTheDocument()
    expect(screen.getByText('Unavailable subject')).toBeInTheDocument()
    expect(screen.getByText(/branch/)).toBeInTheDocument()
    expect(screen.getByText(/persisted/)).toBeInTheDocument()
    expect(screen.getByText(/missing|untrusted/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(rejectedPath)
    expect(document.body.textContent).not.toContain(JSON.stringify(body))
  })
})
