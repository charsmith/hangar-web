export type RunOutcome = 'success' | 'error' | 'partial' | 'running' | 'rejected' | 'completed'
export type RunKind = 'team' | 'chain'
export type MemberRole = 'coordinator' | 'specialist'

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
  // older flat format (kept for compatibility)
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
  kind?: string        // 'target' | 'shared'
  memberName?: string
  repoDir?: string     // the actual repo being worked on
  worktreePath?: string
  branch?: string
  base?: string
  commits?: { hash: string; subject: string }[]
  // legacy fields
  path?: string
  commit?: string
}

export interface RunManifest {
  charter: string
  kind: RunKind
  run_id: string
  task: string
  workDir: string
  started: string
  budget: number
  coordinator_pid?: number
  charter_file?: string
  charter_commit?: string
  members?: RunMember[]
  completed?: string
  outcome?: RunOutcome
  usage?: RunUsage
  worktree?: string
  worktrees?: WorktreeInfo[]
}

// --- Derived / API shapes ---

export interface RunSummary {
  charter: string
  kind: RunKind
  run_id: string
  task: string
  started: string
  completed?: string
  outcome?: RunOutcome
  cost?: number
  durationMs?: number
  memberCount?: number
  targetDir?: string   // basename of the repo/dir the run worked on
}

export interface RunDetail extends RunManifest {
  durationMs?: number
  cost: number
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
  date: string // 'YYYY-MM-DD'
  success: number
  error: number
  partial: number
  running: number
  total: number
}

export interface CostByDay {
  date: string // 'YYYY-MM-DD'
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

export interface PaginatedRuns {
  runs: RunSummary[]
  total: number
  limit: number
  offset: number
}

export interface ListRunsOptions {
  charter?: string
  limit?: number
  offset?: number
  search?: string
  outcome?: RunOutcome
}
