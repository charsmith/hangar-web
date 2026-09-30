import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommitDetailViewer } from '@/components/runs/CommitDetailViewer'
import type { CommitDetailEnvelope } from '@/lib/types/commits'

const sha = 'a'.repeat(40)
function detail(overrides: Record<string, unknown> = {}): CommitDetailEnvelope {
  return {
    state: 'ok', source: 'saved', inspectionSource: 'snapshot', charter: 'charter', run_id: 'run', worktreeIndex: 0, worktreePath: null,
    header: { sha, shortSha: sha.slice(0, 8), subject: 'Persisted change', message: 'Persisted change', provenance: 'merged', status: 'modified', authorName: null, authorEmail: null, authoredAt: null, committerName: null, committerEmail: null, committedAt: null },
    summary: { filesChanged: 4, additions: 1, deletions: 1, binaryFiles: 1, renamedFiles: 1, filesOmitted: 1, filesNotListed: 0 },
    files: [
      { file: { path: 'complete.ts', status: 'modified', additions: 1, deletions: 1, binary: false, patchState: 'complete' }, lines: [{ kind: 'addition', text: 'new' }, { kind: 'deletion', text: 'old' }] },
      { file: { path: 'large.ts', status: 'modified', additions: 0, deletions: 0, binary: false, patchState: 'truncated' }, lines: [] },
      { file: { path: 'omitted.ts', status: 'modified', additions: 0, deletions: 0, binary: false, patchState: 'omitted' }, lines: [] },
      { file: { path: 'image.png', status: 'binary', additions: 0, deletions: 0, binary: true, patchState: 'binary' }, lines: [] },
    ], uncommittedChanges: [], ...overrides,
  } as unknown as CommitDetailEnvelope
}

describe('saved snapshot patch-state rendering', () => {
  it('labels saved provenance and displays complete, truncated, omitted, binary and empty content states distinctly', () => {
    const value = detail({
      summary: { filesChanged: 5, additions: 1, deletions: 1, binaryFiles: 1, renamedFiles: 1, filesOmitted: 1, filesNotListed: 0 },
      files: [
        ...detail().files,
        { file: { path: 'blank.txt', status: 'modified', additions: 0, deletions: 0, binary: false, patchState: 'empty' }, lines: [] },
      ],
    })
    render(<CommitDetailViewer detail={value} isLoading={false} onBack={vi.fn()} />)
    expect(screen.getByText(/saved|snapshot/i)).toBeInTheDocument()
    expect(screen.getByText('new')).toBeInTheDocument()
    expect(screen.getByText(/truncated/i)).toBeInTheDocument()
    expect(screen.getByText(/omitted/i)).toBeInTheDocument()
    expect(screen.getByText(/binary/i)).toBeInTheDocument()
    expect(screen.getByText('No content changes.')).toBeInTheDocument()
    const emptyFile = screen.getByText(/blank\.txt/).closest('details')
    expect(emptyFile).toBeInTheDocument()
    expect(emptyFile).toHaveTextContent(/No content changes\./)
  })

  it('renders commit detail skeleton while loading instead of a spinner', () => {
    const { container } = render(<CommitDetailViewer detail={undefined} isLoading onBack={vi.fn()} />)
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
  })
})
