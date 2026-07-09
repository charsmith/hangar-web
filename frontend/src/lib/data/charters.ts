import 'server-only'
import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'
import yaml from 'js-yaml'
import matter from 'gray-matter'
import type { CharterSummary, CharterDetail, CharterMember, CharterChainStep, AgentDefinition } from '../types/charter'
import { listRuns, getCharterRunCount, getCharterLastRun } from './runs'

/** All directories to search for charter YAML files (deduped, existing only). */
export function getChartersDirs(): string[] {
  const dirs = [
    process.env.CHARTERS_DIR ?? '/data/charters',
  ]
  const hangarDir = process.env.HANGAR_DIR
  if (hangarDir) dirs.push(path.join(hangarDir, 'charters'))
  return [...new Set(dirs)].filter((d) => { try { return fs.statSync(d).isDirectory() } catch { return false } })
}

/** All directories to search for agent .md files (deduped, existing only). */
export function getAgentsDirs(): string[] {
  const dirs = [
    process.env.AGENTS_DIR ?? '/data/agents',
  ]
  const hangarDir = process.env.HANGAR_DIR
  if (hangarDir) dirs.push(path.join(hangarDir, 'agents'))
  return [...new Set(dirs)].filter((d) => { try { return fs.statSync(d).isDirectory() } catch { return false } })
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
  const summaries: CharterSummary[] = []
  const seen = new Set<string>()

  for (const chartersDir of getChartersDirs()) {
    let files: string[]
    try { files = fs.readdirSync(chartersDir) } catch { continue }

    for (const file of files) {
      if (!file.endsWith('.yaml') || file.includes('.bak.')) continue
      const filePath = path.join(chartersDir, file)
      const charter = parseCharterFile(filePath)
      if (!charter || seen.has(charter.name)) continue
      seen.add(charter.name)

      const runCount = getCharterRunCount(charter.name)
      const lastRun = getCharterLastRun(charter.name)
      const { runs } = listRuns({ charter: charter.name, limit: 100 })
      const completed = runs.filter((r) => r.outcome && r.outcome !== 'running')
      const successRate =
        completed.length > 0
          ? (completed.filter((r) => r.outcome === 'success').length / completed.length) * 100
          : undefined

      summaries.push({ name: charter.name, kind: charter.kind, description: charter.description, runCount, lastRun, successRate })
    }
  }

  summaries.sort((a, b) => a.name.localeCompare(b.name))
  return summaries
}

export function getCharter(name: string): CharterDetail | null {
  for (const chartersDir of getChartersDirs()) {
    const filePath = path.join(chartersDir, `${name}.yaml`)
    if (!fs.existsSync(filePath)) continue
    const charter = parseCharterFile(filePath)
    if (!charter) continue
    const { runs: recentRuns } = listRuns({ charter: name, limit: 20 })
    return { name: charter.name, kind: charter.kind, description: charter.description, raw: charter.raw, parsed: charter.parsed, members: charter.members, steps: charter.steps, filePath, recentRuns }
  }
  return null
}

/**
 * Return the YAML of a charter as it existed at a specific git commit.
 * Tries all known charter repo roots. Returns null if git is unavailable.
 */
export function getCharterAtCommit(charterName: string, commit: string): string | null {
  for (const chartersDir of getChartersDirs()) {
    try {
      // chartersDir may be a git repo root or a subdirectory — find the root
      const gitRoot = execSync(`git -C "${chartersDir}" rev-parse --show-toplevel`, { encoding: 'utf-8', stdio: ['pipe','pipe','pipe'] }).trim()
      const relPath = path.relative(gitRoot, path.join(chartersDir, `${charterName}.yaml`))
      return execSync(`git -C "${gitRoot}" show "${commit}:${relPath}"`, { encoding: 'utf-8', stdio: ['pipe','pipe','pipe'] })
    } catch { /* try next dir */ }
  }
  return null
}

function parseAgentFile(filePath: string): AgentDefinition | null {
  let raw: string
  try { raw = fs.readFileSync(filePath, 'utf-8') } catch { return null }
  let frontmatter: Record<string, unknown> | undefined
  let description: string | undefined
  let model: string | undefined
  try {
    const parsed = matter(raw)
    frontmatter = parsed.data as Record<string, unknown>
    description = (parsed.data.description as string | undefined) ??
      parsed.content.split('\n').find((l) => l.trim().length > 0 && !l.startsWith('#'))?.trim()
    model = parsed.data.model as string | undefined
  } catch { /* raw as-is */ }
  return { name: path.basename(filePath, '.md'), description, model, raw, frontmatter, filePath }
}

export function getAgent(name: string): AgentDefinition | null {
  const baseName = name.endsWith('.md') ? name : `${name}.md`
  for (const agentsDir of getAgentsDirs()) {
    const filePath = path.join(agentsDir, baseName)
    if (fs.existsSync(filePath)) return parseAgentFile(filePath)
  }
  return null
}

export function listAgents(): AgentDefinition[] {
  const seen = new Set<string>()
  const agents: AgentDefinition[] = []
  for (const agentsDir of getAgentsDirs()) {
    let files: string[]
    try { files = fs.readdirSync(agentsDir) } catch { continue }
    for (const file of files) {
      if (!file.endsWith('.md') || seen.has(file)) continue
      seen.add(file)
      const agent = parseAgentFile(path.join(agentsDir, file))
      if (agent) agents.push(agent)
    }
  }
  return agents.sort((a, b) => a.name.localeCompare(b.name))
}
