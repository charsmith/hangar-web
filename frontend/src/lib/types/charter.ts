import type { PaginatedResponse, RunSummary } from './run'
export type CharterKind = 'team' | 'chain'
export interface CharterMember {
  agent: string
  cname?: string
  role?: 'coordinator' | 'specialist'
  count?: number
  model?: string
}
export interface CharterChainStep {
  agent: string | null
  cname?: string
  model?: string
  system_prompt?: string
}
export interface CharterSummary {
  name: string
  kind: CharterKind
  description?: string
  runCount: number
  lastRun?: string
  successRate?: number
}
export interface CharterDetail {
  name: string
  kind: CharterKind
  description?: string
  raw: string
  parsed: Record<string, unknown>
  members?: CharterMember[]
  steps?: CharterChainStep[]
  filePath: string
  recentRuns?: RunSummary[]
}
export interface AgentDefinition {
  name: string
  description?: string
  model?: string
  raw: string
  frontmatter?: Record<string, unknown>
  filePath: string
}
export type PaginatedCharters = PaginatedResponse<CharterSummary>
export interface PublicRepoPath {
  repo: 'hangar' | 'pi_agents'
  path: string
}
export interface PublicAgentCandidate {
  name: string
  file: PublicRepoPath
  usedByOthers?: string[]
}
export interface PublicSharedAgent {
  name: string
  usedByOthers: string[]
}
export interface CharterDeletionPreview {
  runCount: number
  charterFile: PublicRepoPath
  exclusiveAgents: PublicAgentCandidate[]
  sharedAgents: PublicSharedAgent[]
  deletable: boolean
}
export interface CharterDeletionRequest {
  deleteAgents: string[]
  commitMessage: string
}
export interface CleanupRepoResult {
  repo: 'hangar' | 'pi_agents'
  success: boolean
  phase?: 'validation' | 'remove' | 'commit' | 'rollback'
  sha?: string
  rollbackSucceeded?: boolean
  error?: string
}
export interface CharterCleanupResult {
  success: boolean
  deletedRuns: boolean
  gitResults: CleanupRepoResult[]
  errors: string[]
  partial?: boolean
}
