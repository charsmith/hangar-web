export type CommitProvenance = 'merged' | 'branch'
export interface CommitRecord { hash: string; subject: string; provenance: CommitProvenance }
export interface ChangeRecord { path: string; status: string }
export type CommitState = 'ok' | 'empty' | 'unavailable' | 'degraded'
export interface WorktreeCommits { path: string; branch?: string; commits: CommitRecord[]; changes?: ChangeRecord[]; state: CommitState; source?: 'live' | 'persisted'; degraded?: boolean }
export interface RunCommits { charter: string; run_id: string; worktrees: WorktreeCommits[]; status: string }
