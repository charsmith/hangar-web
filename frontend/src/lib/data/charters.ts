import 'server-only'
import fs from 'fs'
import path from 'path'
import * as childProcess from 'child_process'
import yaml from 'js-yaml'
import matter from 'gray-matter'
import type { RunSummary } from '../types/run'
import type {
  AgentDefinition,
  CharterChainStep,
  CharterDetail,
  CharterKind,
  CharterMember,
  CharterSummary,
  PaginatedCharters,
} from '../types/charter'
import { getGroupedRunSummaries, getSuccessContribution } from './runs'

export type CatalogSource = 'hangar' | 'pi_agents'
interface ParsedCharter {
  name: string
  kind: CharterKind
  description?: string
  members?: CharterMember[]
  steps?: CharterChainStep[]
  raw: string
  parsed: Record<string, unknown>
}
export interface CharterSourceRecord {
  name: string
  extension: '.yaml' | '.yml'
  source: CatalogSource
  readPath: string
  repoRelativePath: string | null
  parsed: ParsedCharter
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function existingDirs(
  entries: Array<{ dir: string | undefined; source: CatalogSource }>
): Array<{ dir: string; source: CatalogSource }> {
  const seen = new Set<string>()
  return entries.filter((entry): entry is { dir: string; source: CatalogSource } => {
    if (!entry.dir || seen.has(entry.dir)) return false
    try {
      if (!fs.statSync(entry.dir).isDirectory()) return false
    } catch {
      return false
    }
    seen.add(entry.dir)
    return true
  })
}
export function getCharterSources(): Array<{ dir: string; source: CatalogSource }> {
  return existingDirs([
    {
      dir: process.env.HANGAR_DIR ? path.join(process.env.HANGAR_DIR, 'charters') : undefined,
      source: 'hangar',
    },
    { dir: process.env.CHARTERS_DIR ?? '/data/charters', source: 'pi_agents' },
  ])
}
export function getAgentSources(): Array<{ dir: string; source: CatalogSource }> {
  return existingDirs([
    {
      dir: process.env.HANGAR_DIR ? path.join(process.env.HANGAR_DIR, 'agents') : undefined,
      source: 'hangar',
    },
    { dir: process.env.AGENTS_DIR ?? '/data/agents', source: 'pi_agents' },
  ])
}
export function getChartersDirs(): string[] {
  return getCharterSources().map((item) => item.dir)
}
export function getAgentsDirs(): string[] {
  return getAgentSources().map((item) => item.dir)
}
function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
function agentIdentity(value: Record<string, unknown>): string | null {
  const identity = stringValue(value.agent) ?? stringValue(value.name)
  return identity ? identity.replace(/\.md$/, '') : null
}
function parseCharterFile(filePath: string): ParsedCharter | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    const loaded = yaml.load(raw) as unknown
    if (!isRecord(loaded)) return null
    const match = path.basename(filePath).match(/^(.*)(\.ya?ml)$/)
    if (!match) return null
    const name = match[1]
    const kind: CharterKind = loaded.kind === 'chain' ? 'chain' : 'team'
    const description = stringValue(loaded.description) ?? stringValue(loaded.task)?.slice(0, 120)
    let members: CharterMember[] | undefined
    let steps: CharterChainStep[] | undefined
    if (kind === 'chain') {
      const source = Array.isArray(loaded.members)
        ? loaded.members
        : Array.isArray(loaded.steps)
          ? loaded.steps
          : []
      steps = source.filter(isRecord).map((item) => ({
        agent: agentIdentity(item),
        ...(stringValue(item.cname) ? { cname: stringValue(item.cname) } : {}),
        ...(stringValue(item.model) ? { model: stringValue(item.model) } : {}),
        ...(stringValue(item.system_prompt)
          ? { system_prompt: stringValue(item.system_prompt) }
          : {}),
      }))
    } else if (Array.isArray(loaded.members))
      members = loaded.members.filter(isRecord).map((item) => ({
        agent: agentIdentity(item) ?? '',
        ...(stringValue(item.cname) ? { cname: stringValue(item.cname) } : {}),
        role: item.role === 'coordinator' ? 'coordinator' : 'specialist',
        ...(typeof item.count === 'number' ? { count: item.count } : {}),
        ...(stringValue(item.model) ? { model: stringValue(item.model) } : {}),
      }))
    return { name, kind, description, members, steps, raw, parsed: loaded }
  } catch {
    return null
  }
}
function orderedFiles(dir: string): string[] {
  let files: string[]
  try {
    files = fs.readdirSync(dir)
  } catch {
    return []
  }
  return files
    .filter((file) => {
      if (!/^-?[A-Za-z0-9][A-Za-z0-9._-]*\.ya?ml$/.test(file) || file.includes('.bak.')) return false
      try { return !fs.lstatSync(path.join(dir, file)).isSymbolicLink() } catch { return false }
    })
    .sort((a, b) => {
      const an = a.replace(/\.ya?ml$/, ''),
        bn = b.replace(/\.ya?ml$/, '')
      if (an === bn) return a.endsWith('.yaml') ? -1 : 1
      return a.localeCompare(b)
    })
}
export function collectCharterSourceRecords(): CharterSourceRecord[] {
  const result: CharterSourceRecord[] = []
  for (const { dir, source } of getCharterSources())
    for (const file of orderedFiles(dir)) {
      const readPath = path.join(dir, file)
      const parsed = parseCharterFile(readPath)
      if (!parsed) continue
      const extension = file.endsWith('.yaml') ? '.yaml' : '.yml'
      result.push({
        name: parsed.name,
        extension,
        source,
        readPath,
        repoRelativePath: path.join('charters', file),
        parsed,
      })
    }
  return result
}
export function resolveVisibleCharters(): CharterSourceRecord[] {
  const seen = new Set<string>()
  return collectCharterSourceRecords().filter((record) => {
    if (seen.has(record.name)) return false
    seen.add(record.name)
    return true
  })
}
function summary(record: CharterSourceRecord, groupedRuns: Map<string, RunSummary[]>): CharterSummary {
  const runs = groupedRuns.get(record.name) ?? []
  const contribution = runs.map(getSuccessContribution).filter((item) => item.eligible)
  return {
    name: record.name,
    kind: record.parsed.kind,
    description: record.parsed.description,
    runCount: runs.length,
    lastRun: runs[0]?.started,
    successRate: contribution.length
      ? (contribution.filter((item) => item.successful).length * 100) / contribution.length
      : undefined,
  }
}
export function collectAllCharters(): CharterSummary[] {
  const groupedRuns = getGroupedRunSummaries()
  return resolveVisibleCharters()
    .map((record) => summary(record, groupedRuns))
    .sort((a, b) => a.name.localeCompare(b.name))
}
export function listCharters(): CharterSummary[] {
  return collectAllCharters()
}
export function listChartersPage(
  options: { page?: number; page_size?: number } = {}
): PaginatedCharters {
  const page = options.page ?? 1,
    pageSize = options.page_size ?? 50,
    all = collectAllCharters()
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    total: all.length,
    page,
    page_size: pageSize,
  }
}
export function getCharter(name: string): CharterDetail | null {
  const record = resolveVisibleCharters().find((item) => item.name === name)
  if (!record) return null
  const groupedRuns = getGroupedRunSummaries()
  return {
    name: record.name,
    kind: record.parsed.kind,
    description: record.parsed.description,
    raw: record.parsed.raw,
    parsed: record.parsed.parsed,
    members: record.parsed.members,
    steps: record.parsed.steps,
    filePath: record.readPath,
    recentRuns: (groupedRuns.get(name) ?? []).slice(0, 20),
  }
}
export function getCharterAtCommit(charterName: string, commit: string): string | null {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(charterName) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(commit)
  )
    return null
  for (const record of resolveVisibleCharters().filter((item) => item.name === charterName)) {
    try {
      const root = childProcess
        .execFileSync(
          'git',
          ['-C', path.dirname(record.readPath), 'rev-parse', '--show-toplevel'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
        )
        .trim()
      const canonicalRoot = fs.realpathSync(root)
      const canonicalReadPath = fs.realpathSync(record.readPath)
      const relative = path.relative(canonicalRoot, canonicalReadPath)
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
        continue
      return childProcess.execFileSync(
        'git',
        ['-C', canonicalRoot, 'show', `${commit}:${relative}`],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      )
    } catch {
      /* next */
    }
  }
  return null
}
function parseAgentFile(filePath: string): AgentDefinition | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    let frontmatter: Record<string, unknown> | undefined
    let description: string | undefined
    let model: string | undefined
    try {
      const parsed = matter(raw)
      frontmatter = parsed.data as Record<string, unknown>
      description =
        stringValue(parsed.data.description) ??
        parsed.content
          .split('\n')
          .find((line) => line.trim() && !line.startsWith('#'))
          ?.trim()
      model = stringValue(parsed.data.model)
    } catch {
      /* raw */
    }
    return { name: path.basename(filePath, '.md'), description, model, raw, frontmatter, filePath }
  } catch {
    return null
  }
}
export function getAgent(name: string): AgentDefinition | null {
  const safeName = name.replace(/\.md$/, '')
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(safeName)) return null
  for (const { dir } of getAgentSources()) {
    const file = path.join(dir, `${safeName}.md`)
    if (fs.existsSync(file)) return parseAgentFile(file)
  }
  return null
}
export function listAgents(): AgentDefinition[] {
  const seen = new Set<string>(),
    result: AgentDefinition[] = []
  for (const { dir } of getAgentSources()) {
    let files: string[] = []
    try {
      files = fs.readdirSync(dir)
    } catch {
      continue
    }
    for (const file of files.sort()) {
      if (!file.endsWith('.md') || seen.has(file)) continue
      const parsed = parseAgentFile(path.join(dir, file))
      if (parsed) {
        seen.add(file)
        result.push(parsed)
      }
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}
