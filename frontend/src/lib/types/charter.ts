export type CharterKind = 'team' | 'chain'

export interface CharterMember {
  agent: string
  cname?: string
  role?: 'coordinator' | 'specialist'
  count?: number
  model?: string
}

export interface CharterChainStep {
  agent: string
  cname?: string
  model?: string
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
  raw: string // raw YAML text
  parsed: Record<string, unknown> // parsed YAML object
  members?: CharterMember[]
  steps?: CharterChainStep[]
  filePath: string
  recentRuns?: import('./run').RunSummary[]
}

export interface AgentDefinition {
  name: string
  description?: string
  model?: string
  raw: string // raw markdown
  frontmatter?: Record<string, unknown>
  filePath: string
}
