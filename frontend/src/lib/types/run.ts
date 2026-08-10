export type TeamState = 'starting' | 'running' | 'suspended' | 'completed' | 'failed' | 'killed'
export type ProducerOutcome =
  'success' | 'rejected' | 'completed' | 'error' | 'partial' | 'running' | 'delivery_failed' | 'merge_failed'
/** @deprecated use ProducerOutcome */
export type RunOutcome = ProducerOutcome
export type DisplayStatus = TeamState | 'partial' | 'rejected'
export type DurationQuality = 'exact' | 'heuristic' | 'unavailable'
export type DurationSource = 'manifest' | 'task-ledger' | 'member-usage' | 'none'
export interface RunDurationBreakdown {
  wallClockMs: number | null
  processingMs: number | null
  idleMs: number | null
  wallClockQuality: DurationQuality
  processingQuality: DurationQuality
  idleQuality: DurationQuality
  wallClockSource: DurationSource
  processingSource: DurationSource
  idleSource: DurationSource
}
export type RunResult = 'success' | 'rejected' | 'failure' | 'partial' | 'unknown'
export type RunKind = 'team' | 'chain'
export type MemberRole = 'coordinator' | 'specialist'
export type ChainStepStatus = 'pending' | 'running' | 'stopped' | 'waiting' | 'done' | 'error'

export interface RunMemberUsage {
  turns: number
  input: number
  output: number
  cost: number
  elapsedMs: number
}
export interface RunMember {
  agent: string
  cname: string
  role: MemberRole
  model: string | null
  agent_file?: string
  agent_commit?: string
  session_file?: string
  usage?: RunMemberUsage
}
export interface RunUsageTotals {
  turns: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
}
export interface AgentUsageStats {
  turns: number
  input: number
  output: number
  cost: number
  elapsedMs?: number
  cacheRead?: number
  cacheWrite?: number
}
export interface AgentUsage {
  agent: string
  cname?: string
  model?: string
  usage?: AgentUsageStats
  turns?: number
  input?: number
  output?: number
  cost?: number
  elapsedMs?: number
}
export interface RunUsage {
  total_cost: number
  total?: RunUsageTotals
  per_agent: AgentUsage[]
}
export type WorktreeDisposition =
  'merged' | 'no_changes' | 'uncommitted' | 'unmerged' | 'teardown_failed' | 'rejected'
export type TeardownFailureStage =
  | 'status'
  | 'commit_scan'
  | 'target_head'
  | 'fast_forward_check'
  | 'merge'
  | 'containment'
  | 'worktree_remove'
  | 'branch_delete'
  | 'rejection_remove'
  | 'rejection_rename'
export interface WorktreeInfo {
  kind?: string
  memberName?: string
  repoDir?: string
  worktreePath?: string
  branch?: string
  base?: string
  commits?: { hash: string; subject: string }[]
  branch_disposition?: WorktreeDisposition
  retained_branch?: string
  merge_evidence?: {
    base: string
    targetHead: string
    deliveredCommits: string[]
    containedCommits: string[]
  }
  no_changes_evidence?: {
    base: string
    branchHead: string
    statusPorcelain: ''
    zeroCommitsVerified: true
  }
  teardown_error?: { stage: TeardownFailureStage; message: string }
  resolve_hint?: string
  path?: string
  commit?: string
}
export interface ChainRunStep {
  step: number
  agent: string | null
  model: string | null
  status: ChainStepStatus
  output?: string | null
  cost?: number | null
  started?: string | null
  completed?: string | null
  error?: string | null
}

interface RunManifestBase {
  charter: string
  kind: RunKind
  run_id: string
  task: string
  workDir?: string
  started: string
  budget?: number
  completed: string | null
  outcome: ProducerOutcome | null
  coordinator_pid?: number
  charter_file?: string
  charter_commit?: string
  worktree?: string
  worktrees?: WorktreeInfo[]
}
export interface TeamRunManifest extends RunManifestBase {
  kind: 'team'
  team_state?: TeamState
  members?: RunMember[]
  usage?: RunUsage | null
  /** ISO 8601 timestamp of when a suspended team was resumed. Present only when the run was
   *  suspended at least once. */
  resumed_at?: string
}
export interface ChainRunManifest extends RunManifestBase {
  kind: 'chain'
  steps: ChainRunStep[]
  cost: number | null
}
export type RunManifest = TeamRunManifest | ChainRunManifest

interface DerivedRunBase {
  charter: string
  kind: RunKind
  run_id: string
  task: string
  started: string
  /** ISO 8601 timestamp of the most recently modified session file (coms.jsonl,
   *  blackboard.md, task-ledger.json, or manifest.json). Always >= started. */
  lastActivityAt: string
  completed: string | null
  outcome: ProducerOutcome | null
  team_state?: TeamState
  status: DisplayStatus
  result: RunResult
  cost: number | null
  /** Aggregate cost observed in the latest snapshot for an active team. */
  liveCost?: number
  durationMs?: number
  /** Detailed wall-clock, processing, and idle estimates. Optional for legacy payloads. */
  durationBreakdown?: RunDurationBreakdown
  targetDir?: string
}
export interface RunningStep {
  /** Step name — key into StepStats for median lookup */
  step: string
  /** ISO 8601 timestamp of when this step started */
  startedAt: string
}

export interface TaskProgress {
  done: number
  total: number
  runningStep?: RunningStep
  /** Cloned task-ledger subtasks for list-only composition-aware progress. */
  subtasks?: import('./task').TaskSubtask[]
}

export interface RunSummary extends DerivedRunBase {
  memberCount?: number
  taskProgress?: TaskProgress
  /** Normalized project label derived from target metadata. Omitted when unassigned. */
  project?: string
}
export type TeamRunDetail = TeamRunManifest & DerivedRunBase
export type ChainRunDetail = ChainRunManifest & DerivedRunBase
export type RunDetail = TeamRunDetail | ChainRunDetail
export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}
export type PaginatedRuns = PaginatedResponse<RunSummary>
export interface ListRunsOptions {
  charter?: string
  project?: string | null
  page?: number
  page_size?: number
  search?: string
  status?: DisplayStatus
}

export interface ProjectSummary {
  project: string | null
  runCount: number
  activeRuns: number
  successRate: number
  lastRun?: string
}

export type DashboardWindow = 7 | 14 | 30 | 'all'

export interface DashboardStats {
  totalRuns: number
  runsToday: number
  successRate: number
  totalCost: number
  activeRuns: number
  runsByDay: RunsByDay[]
  costByDay: CostByDay[]
  runsByCharter: RunsByCharter[]
}
export interface RunsByDay {
  date: string
  starting: number
  running: number
  suspended: number
  completed: number
  failed: number
  killed: number
  partial: number
  rejected: number
  success: number
  error: number
  total: number
}
export interface CostByDay {
  date: string
  cost: number
}
export interface RunsByCharter {
  charter: string
  count: number
  successRate: number
}
export interface ComsEvent {
  ts: string
  event: 'join' | 'send' | 'receive' | 'reply' | 'leave' | 'broadcast' | 'suspend' | 'resume'
  from: string
  to?: string
  project?: string
  workDir?: string
  msg_id?: string
  group_id?: string | null
  hops?: number
  preview?: string
  body?: string
  error?: string | null
  parse_failed?: boolean
}
export interface SessionData {
  coms: ComsEvent[]
  hasBlackboard: boolean
  hasInfo: boolean
  hasTaskLedger: boolean
}
export interface LaunchRecord {
  target_dir?: string | null
}

/** Per-model aggregated usage statistics for the selected dashboard window. */
export interface ModelUsageStat {
  model: string          // normalized display name
  rawModel: string       // slug after prefix strip, aggregation key
  runs: number
  turns: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  cost: number
}

export interface ModelCostByDayEntry {
  date: string  // yyyy-MM-dd
  costs: { model: string; cost: number }[]
}

export interface ModelStats {
  models: ModelUsageStat[]         // sorted by cost desc
  costByDay: ModelCostByDayEntry[] // exactly the selected window's entries
}
