export type TeamState = 'starting' | 'running' | 'suspended' | 'completed' | 'failed' | 'killed'
export type ProducerOutcome = 'success' | 'rejected' | 'completed' | 'error' | 'partial' | 'running'
/** @deprecated use ProducerOutcome */
export type RunOutcome = ProducerOutcome
export type DisplayStatus = TeamState | 'partial' | 'rejected'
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
export interface WorktreeInfo {
  kind?: string
  memberName?: string
  repoDir?: string
  worktreePath?: string
  branch?: string
  base?: string
  commits?: { hash: string; subject: string }[]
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
  completed: string | null
  outcome: ProducerOutcome | null
  team_state?: TeamState
  status: DisplayStatus
  result: RunResult
  cost: number | null
  durationMs?: number
  targetDir?: string
}
export interface RunSummary extends DerivedRunBase {
  memberCount?: number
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
  page?: number
  page_size?: number
  search?: string
  status?: DisplayStatus
}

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
  event: 'join' | 'send' | 'receive' | 'reply' | 'leave' | 'broadcast'
  from: string
  to?: string
  project?: string
  msg_id?: string
  group_id?: string | null
  hops?: number
  preview?: string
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
