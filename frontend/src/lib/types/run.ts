export type RunOutcome = 'success' | 'error' | 'partial' | 'running'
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

export interface AgentUsage {
  agent: string
  cname: string
  turns: number
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  cost: number
  elapsedMs?: number
}

export interface RunUsage {
  total_cost: number
  total: RunUsageTotals
  per_agent: AgentUsage[]
}

export interface WorktreeInfo {
  path: string
  branch?: string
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
