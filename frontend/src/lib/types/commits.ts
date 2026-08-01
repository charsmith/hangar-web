export type CommitProvenance = 'merged' | 'branch'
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
