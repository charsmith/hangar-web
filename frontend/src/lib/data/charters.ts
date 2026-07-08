import 'server-only'
import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import matter from 'gray-matter'
import type { CharterSummary, CharterDetail, CharterMember, CharterChainStep, AgentDefinition } from '../types/charter'
import { listRuns, getCharterRunCount, getCharterLastRun } from './runs'

function getChartersDir(): string {
  return process.env.CHARTERS_DIR ?? '/data/charters'
}

function getAgentsDir(): string {
  return process.env.AGENTS_DIR ?? '/data/agents'
}

function parseCharterFile(filePath: string): { name: string; kind: 'team' | 'chain'; description?: string; members?: CharterMember[]; steps?: CharterChainStep[]; raw: string; parsed: Record<string, unknown> } | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = yaml.load(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null

    const name = path.basename(filePath, '.yaml')
    const kind: 'team' | 'chain' = (parsed.kind as string) === 'chain' ? 'chain' : 'team'
    const description = (parsed.description as string | undefined) ??
      (parsed.task as string | undefined)?.slice(0, 120)

    // Extract members for teams
    let members: CharterMember[] | undefined
    if (Array.isArray(parsed.members)) {
      members = (parsed.members as Record<string, unknown>[]).map((m) => ({
        agent: String(m.agent ?? ''),
        cname: m.cname ? String(m.cname) : undefined,
        role: (m.role as 'coordinator' | 'specialist') ?? 'specialist',
        count: m.count as number | undefined,
        model: m.model ? String(m.model) : undefined,
      }))
    }

    // Extract steps for chains
    let steps: CharterChainStep[] | undefined
    if (Array.isArray(parsed.steps)) {
      steps = (parsed.steps as Record<string, unknown>[]).map((s) => ({
        agent: String(s.agent ?? ''),
        cname: s.cname ? String(s.cname) : undefined,
        model: s.model ? String(s.model) : undefined,
      }))
    }

    return { name, kind, description, members, steps, raw, parsed }
  } catch {
    return null
  }
}

export function listCharters(): CharterSummary[] {
  const chartersDir = getChartersDir()
  const summaries: CharterSummary[] = []

  let files: string[]
  try {
    files = fs.readdirSync(chartersDir)
  } catch {
    return []
  }

  for (const file of files) {
    // Skip backups and non-yaml
    if (!file.endsWith('.yaml') || file.includes('.bak.')) continue

    const filePath = path.join(chartersDir, file)
    const charter = parseCharterFile(filePath)
    if (!charter) continue

    const runCount = getCharterRunCount(charter.name)
    const lastRun = getCharterLastRun(charter.name)

    // Rough success rate from recent runs
    const { runs } = listRuns({ charter: charter.name, limit: 100 })
    const completed = runs.filter((r) => r.outcome && r.outcome !== 'running')
    const successRate =
      completed.length > 0
        ? (completed.filter((r) => r.outcome === 'success').length / completed.length) * 100
        : undefined

    summaries.push({
      name: charter.name,
      kind: charter.kind,
      description: charter.description,
      runCount,
      lastRun,
      successRate,
    })
  }

  summaries.sort((a, b) => a.name.localeCompare(b.name))
  return summaries
}

export function getCharter(name: string): CharterDetail | null {
  const chartersDir = getChartersDir()
  const filePath = path.join(chartersDir, `${name}.yaml`)

  if (!fs.existsSync(filePath)) return null

  const charter = parseCharterFile(filePath)
  if (!charter) return null

  const { runs: recentRuns } = listRuns({ charter: name, limit: 20 })

  return {
    name: charter.name,
    kind: charter.kind,
    description: charter.description,
    raw: charter.raw,
    parsed: charter.parsed,
    members: charter.members,
    steps: charter.steps,
    filePath,
    recentRuns,
  }
}

export function getAgent(name: string): AgentDefinition | null {
  const agentsDir = getAgentsDir()
  // Try .md extension; agent name may or may not include extension
  const baseName = name.endsWith('.md') ? name : `${name}.md`
  const filePath = path.join(agentsDir, baseName)

  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }

  let frontmatter: Record<string, unknown> | undefined
  let description: string | undefined
  let model: string | undefined

  try {
    const parsed = matter(raw)
    frontmatter = parsed.data as Record<string, unknown>
    description = (parsed.data.description as string | undefined) ??
      parsed.content.split('\n').find((l) => l.trim().length > 0 && !l.startsWith('#'))?.trim()
    model = parsed.data.model as string | undefined
  } catch {
    // gray-matter failed — use raw as-is
  }

  return {
    name: path.basename(baseName, '.md'),
    description,
    model,
    raw,
    frontmatter,
    filePath,
  }
}

export function listAgents(): AgentDefinition[] {
  const agentsDir = getAgentsDir()
  const agents: AgentDefinition[] = []

  let files: string[]
  try {
    files = fs.readdirSync(agentsDir)
  } catch {
    return []
  }

  for (const file of files) {
    if (!file.endsWith('.md')) continue
    const agent = getAgent(path.basename(file, '.md'))
    if (agent) agents.push(agent)
  }

  return agents.sort((a, b) => a.name.localeCompare(b.name))
}
