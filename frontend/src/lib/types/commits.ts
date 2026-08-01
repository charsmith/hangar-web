export type CommitProvenance = 'merged' | 'branch'
export interface CommitFile { path: string; oldPath?: string; status: string; additions: number; deletions: number; binary: boolean }
export interface ChangedFilesSummary { filesChanged: number; additions: number; deletions: number; binaryFiles: number; renamedFiles: number }
export type DiffLineKind = 'context' | 'addition' | 'deletion' | 'hunk' | 'file-header' | 'meta'
export interface DiffLine { kind: DiffLineKind; text: string; oldLine?: number; newLine?: number }
export interface CommitHeader { sha: string; shortSha: string; subject: string; message: string; provenance: CommitProvenance; status: string; authorName: string | null; authorEmail: string | null; authoredAt: string | null; committerName: string | null; committerEmail: string | null; committedAt: string | null }
export interface CommitFileDetail { file: CommitFile; lines: DiffLine[]; diffText?: string }
export interface CommitDetail { charter: string; run_id: string; worktreeIndex: number; worktreePath: string; source: 'live' | 'persisted'; header: CommitHeader; summary: ChangedFilesSummary; files: CommitFileDetail[]; uncommittedChanges: ChangeRecord[] }
export type CommitDetailState = 'ok' | 'empty' | 'persisted-only' | 'worktree-unavailable' | 'missing-commit'
export type CommitDetailEnvelope = (CommitDetail & { state: 'ok' | 'empty' }) | { state: 'persisted-only' | 'worktree-unavailable' | 'missing-commit'; source: 'persisted' | 'none'; message: string; header?: CommitHeader; charter?: string; run_id?: string; worktreeIndex?: number }
export interface CommitRecord { hash: string; subject: string; provenance: CommitProvenance }
export interface ChangeRecord { path: string; status: string }
export type CommitState = 'ok' | 'empty' | 'unavailable' | 'degraded'
export interface WorktreeCommits {
  path: string
  kind?: string
  memberName?: string
  worktreePath?: string
  repoDir?: string
  branch?: string
  base?: string
  branch_disposition?: string
  merge_evidence?: Record<string, unknown>
  no_changes_evidence?: Record<string, unknown>
  commits: CommitRecord[]
  changes?: ChangeRecord[]
  state: CommitState
  source?: 'live' | 'persisted'
  degraded?: boolean
}
export interface RunCommits { charter: string; run_id: string; worktrees: WorktreeCommits[]; status: string }
