export type CommitProvenance = 'merged' | 'branch'
export type CommitInspectionSource = 'worktree' | 'repo' | 'target-repo' | 'persisted' | 'snapshot'
export type FilePatchState = 'complete' | 'truncated' | 'omitted' | 'binary' | 'empty'
export type CommitDiffState = 'complete' | 'partial'
export interface CommitContext { source: 'delivered' | 'branch'; provenance: CommitProvenance }
export interface CommitFile { path: string; oldPath?: string; status: string; additions: number; deletions: number; binary: boolean; id?: string; patchState?: FilePatchState; patch?: string }
export interface ChangedFilesSummary { filesChanged: number; additions: number; deletions: number; binaryFiles: number; renamedFiles: number; filesOmitted?: number; filesNotListed?: number }
export type DiffLineKind = 'context' | 'addition' | 'deletion' | 'hunk' | 'file-header' | 'meta'
export interface DiffLine { kind: DiffLineKind; text: string; oldLine?: number; newLine?: number }
export interface CommitHeader { sha: string; shortSha: string; subject: string; message: string; provenance: CommitProvenance; status: string; authorName: string | null; authorEmail: string | null; authoredAt: string | null; committerName: string | null; committerEmail: string | null; committedAt: string | null }
export interface CommitFileDetail { file: CommitFile; lines: DiffLine[]; diffText?: string }
export interface PersistedCommitSnapshotFile { path: string; oldPath?: string; status: string; additions: number; deletions: number; binary: boolean; patchState: FilePatchState; patch?: string }
export interface PersistedCommitSnapshotV1 {
  schemaVersion: 1; hash: string; capturedAt: string
  header: { subject: string; message: string; authorName: string | null; authorEmail: string | null; authoredAt: string | null; committerName: string | null; committerEmail: string | null; committedAt: string | null }
  summary: { filesChanged: number; additions: number; deletions: number; binaryFiles: number; renamedFiles: number; filesOmitted: number; filesNotListed: number }
  files: PersistedCommitSnapshotFile[]; diffState: CommitDiffState
}
export interface CommitDetail { charter: string; run_id: string; worktreeIndex: number; worktreePath: string | null; repoDir?: string | null; path?: string | null; source: 'live' | 'persisted'; inspectionSource?: CommitInspectionSource; header: CommitHeader; summary: ChangedFilesSummary; files: CommitFileDetail[]; uncommittedChanges: ChangeRecord[]; worktreePathDiagnostic?: string; pathDiagnostics?: PathDiagnostics }
export type CommitDetailState = 'ok' | 'empty' | 'persisted-only' | 'worktree-unavailable' | 'missing-commit'
export type CommitDetailEnvelope = (CommitDetail & { state: 'ok' | 'empty' }) | { state: 'persisted-only' | 'worktree-unavailable' | 'missing-commit'; source: 'persisted' | 'none'; inspectionSource: 'persisted'; message: string; header?: CommitHeader; charter?: string; run_id?: string; worktreeIndex?: number; worktreePath?: string | null; repoDir?: string | null; path?: string | null; worktreePathDiagnostic?: string; pathDiagnostics?: PathDiagnostics }
export interface CommitRecord { hash: string; subject: string; provenance: CommitProvenance; contexts: CommitContext[]; timestamp?: string | null }
export interface CommitLocation {
  worktreeIndex: number; path: string | null; repoDir: string | null; locationSource: 'live' | 'persisted'; worktreeSource: 'live' | 'persisted'; provenance: CommitProvenance; timestamp: string | null; branch?: string; kind?: string; member?: string
}
export interface FlattenedCommit extends CommitRecord { worktreeIndex: number; worktreePath: string | null; worktreeSource: 'live' | 'persisted'; timestamp: string | null; locations: CommitLocation[] }
export interface ChangeRecord { path: string; status: string }
export type CommitState = 'ok' | 'empty' | 'unavailable' | 'degraded'
export interface SafePathValue { value: string | null; reason?: string }
export interface PathDiagnostics { path: SafePathValue; worktreePath: SafePathValue; repoDir: SafePathValue }
export interface WorktreeCommits {
  path: string | null; kind?: string; memberName?: string; worktreePath: string | null; repoDir: string | null; pathDiagnostics: PathDiagnostics; branch?: string; base?: string; branch_disposition?: string
  merge_evidence?: Record<string, unknown>; no_changes_evidence?: Record<string, unknown>; commits: CommitRecord[]; changes?: ChangeRecord[]; state: CommitState; source?: 'live' | 'persisted'; degraded?: boolean; truncated?: boolean; truncationReason?: 'history-cap' | 'response-cap'
}
export interface RunCommits { charter: string; run_id: string; worktrees: WorktreeCommits[]; status: string; items: FlattenedCommit[]; total: number; page: number; page_size: number; degraded?: boolean; truncated?: boolean; historyTruncated?: boolean }
export interface CommitListOptions { page?: number; page_size?: number }
