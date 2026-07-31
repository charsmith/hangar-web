import 'server-only'
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import type {
  CharterCleanupResult,
  CharterDeletionPreview,
  CleanupRepoResult,
  PublicAgentCandidate,
  PublicRepoPath,
  PublicSharedAgent,
} from '../types/charter'
import {
  collectCharterSourceRecords,
  getAgent,
  resolveVisibleCharters,
  type CatalogSource,
  type CharterSourceRecord,
} from './charters'
import { getCharterRunCount } from './runs'

export class CleanupError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'CleanupError'
    this.status = status
  }
}
function fail(status: number, message: string): never {
  throw new CleanupError(status, message)
}
function validateName(name: string, label = 'name'): void {
  if (!name || name === '.' || name === '..' || !/^-?[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('/') || name.includes('\\') || path.isAbsolute(name)) fail(400, `Invalid ${label}`)
}
function repoRoot(source: CatalogSource): string | null {
  return source === 'hangar'
    ? (process.env.HANGAR_DIR ?? null)
    : (process.env.PI_AGENTS_REPO_DIR ?? null)
}
function publicPath(source: CatalogSource, relative: string): PublicRepoPath {
  return { repo: source, path: relative.split(path.sep).join('/') }
}
function isContainedRelative(relative: string): boolean {
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}
interface InternalTarget {
  repo: CatalogSource
  root: string
  relative: string
  absolute: string
}
function validateTarget(source: CatalogSource, relative: string): InternalTarget {
  const configured = repoRoot(source)
  if (!configured) fail(409, `Repository ${source} is not writable`)
  let root: string
  try {
    root = fs.realpathSync(configured)
  } catch {
    fail(409, `Repository ${source} is unavailable`)
  }
  if (!relative || relative.includes('\\0')) fail(409, 'Unsafe target')
  const parts = relative.split(/[\\\\/]+/)
  if (parts.some((part) => !part || part === '.' || part === '..')) fail(409, 'Unsafe target')
  const absolute = path.resolve(root, ...parts)
  const rel = path.relative(root, absolute)
  if (!isContainedRelative(rel)) fail(409, 'Target escapes repository')
  let stat: fs.Stats
  try {
    stat = fs.lstatSync(absolute)
  } catch {
    fail(409, `Target is missing: ${relative}`)
  }
  if (stat.isSymbolicLink() || !stat.isFile()) fail(409, `Unsafe target: ${relative}`)
  let real: string
  try {
    real = fs.realpathSync(absolute)
  } catch {
    fail(409, `Cannot resolve target: ${relative}`)
  }
  const realRel = path.relative(root, real)
  if (!isContainedRelative(realRel)) fail(409, 'Target escapes repository')
  return { repo: source, root, relative: rel, absolute: real }
}
function visibleRecord(name: string): CharterSourceRecord {
  validateName(name, 'charter name')
  const record = resolveVisibleCharters().find((item) => item.name === name)
  if (!record) fail(404, 'Charter not found')
  return record
}
function references(record: CharterSourceRecord): Set<string> {
  const raw = record.parsed.parsed
  const rows =
    record.parsed.kind === 'chain'
      ? Array.isArray(raw.members)
        ? raw.members
        : Array.isArray(raw.steps)
          ? raw.steps
          : []
      : Array.isArray(raw.members)
        ? raw.members
        : []
  const result = new Set<string>()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    const item = row as Record<string, unknown>
    const value =
      typeof item.agent === 'string' && item.agent.trim()
        ? item.agent
        : typeof item.name === 'string' && item.name.trim()
          ? item.name
          : null
    if (value) result.add(value.trim().replace(/\.md$/, ''))
  }
  return result
}
function agentTarget(name: string): InternalTarget | null {
  const definition = getAgent(name)
  if (!definition) return null
  const hangar = process.env.HANGAR_DIR ? path.resolve(process.env.HANGAR_DIR) : null
  const pi = process.env.PI_AGENTS_REPO_DIR ? path.resolve(process.env.PI_AGENTS_REPO_DIR) : null
  const configuredAgents = path.resolve(process.env.AGENTS_DIR ?? '/data/agents')
  const file = path.resolve(definition.filePath)
  const hangarRelative = hangar ? path.relative(hangar, file) : ''
  const piRelative = pi ? path.relative(pi, file) : ''
  const catalogRelative = path.relative(configuredAgents, file)
  if (hangar && isContainedRelative(hangarRelative)) return validateTarget('hangar', hangarRelative)
  if (pi && isContainedRelative(piRelative)) return validateTarget('pi_agents', piRelative)
  // Docker exposes AGENTS_DIR as a narrow read-only catalog mount. Map files
  // selected from that view back to the writable full pi_agents repository.
  if (pi && isContainedRelative(catalogRelative))
    return validateTarget('pi_agents', path.join('agents', catalogRelative))
  return null
}
interface CleanupPlan {
  preview: CharterDeletionPreview
  charter: InternalTarget
  agents: Map<string, InternalTarget>
}
function buildPlan(charterName: string): CleanupPlan {
  const selected = visibleRecord(charterName)
  if (!selected.repoRelativePath) fail(409, 'Charter is not mappable')
  const charter = validateTarget(selected.source, selected.repoRelativePath)
  const targetReferences = references(selected)
  const allRecords = collectCharterSourceRecords()
  const exclusiveAgents: PublicAgentCandidate[] = [],
    sharedAgents: PublicSharedAgent[] = [],
    agents = new Map<string, InternalTarget>()
  for (const name of [...targetReferences].sort()) {
    const otherReferences = allRecords
      .filter((record) => record.readPath !== selected.readPath && references(record).has(name))
      .map((record) => `${record.name} (${record.source})`)
    const target = agentTarget(name)
    if (otherReferences.length) sharedAgents.push({ name, usedByOthers: otherReferences })
    else if (target) {
      agents.set(name, target)
      exclusiveAgents.push({ name, file: publicPath(target.repo, target.relative) })
    }
  }
  const charterFile = publicPath(charter.repo, charter.relative)
  return {
    charter,
    agents,
    preview: {
      runCount: getCharterRunCount(charterName),
      charterFile,
      exclusiveAgents,
      sharedAgents,
      deletable: true,
    },
  }
}
export function getCharterDeletableInfo(
  charterName: string
): CharterDeletionPreview & { charter: PublicRepoPath; uniqueAgents: PublicAgentCandidate[] } {
  const preview = buildPlan(charterName).preview
  return { ...preview, charter: preview.charterFile, uniqueAgents: preview.exclusiveAgents }
}
function gitArgs(root: string, args: string[]): string[] {
  return [
    '-c',
    `safe.directory=${root}`,
    '-c',
    'user.name=Hangar Web',
    '-c',
    'user.email=hangar@local',
    '-C',
    root,
    ...args,
  ]
}
function git(root: string, args: string[]): string {
  return execFileSync('git', gitArgs(root, args), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}
function ensureClean(target: InternalTarget): void {
  let output: string
  try {
    output = git(target.root, ['status', '--porcelain=v1', '--', target.relative])
  } catch {
    fail(409, `Cannot inspect ${target.relative}`)
  }
  if (output.trim()) fail(409, `Cleanup target has caller changes: ${target.relative}`)
}
function executeRepo(
  repo: CatalogSource,
  root: string,
  targets: InternalTarget[],
  message: string
): CleanupRepoResult {
  const relative = [...new Set(targets.map((item) => item.relative))].sort()
  const result: CleanupRepoResult = { repo, success: false }
  try {
    git(root, ['rm', '--', ...relative])
  } catch (error) {
    return {
      ...result,
      phase: 'remove',
      error: error instanceof Error ? error.message : String(error),
    }
  }
  try {
    git(root, ['commit', '--only', '-m', message, '--', ...relative])
    const sha = git(root, ['rev-parse', 'HEAD']).trim()
    return { repo, success: true, sha }
  } catch (error) {
    let rollbackSucceeded = false
    try {
      git(root, ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...relative])
      rollbackSucceeded = true
    } catch {
      rollbackSucceeded = false
    }
    return {
      ...result,
      phase: 'commit',
      rollbackSucceeded,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
export interface CleanupOptions {
  deleteAgents: string[]
  commitMessage: string
}
export function executeCleanup(charterName: string, options: CleanupOptions): CharterCleanupResult {
  validateName(charterName, 'charter name')
  if (
    !options ||
    !Array.isArray(options.deleteAgents) ||
    typeof options.commitMessage !== 'string' ||
    !options.commitMessage.trim() ||
    options.commitMessage.length > 500
  )
    fail(400, 'Invalid cleanup request')
  const plan = buildPlan(charterName)
  const selected = new Set<string>()
  for (const name of options.deleteAgents) {
    if (typeof name !== 'string') fail(400, 'Invalid agent')
    validateName(name, 'agent')
    if (selected.has(name) || !plan.agents.has(name))
      fail(409, `Stale or shared agent selection: ${name}`)
    selected.add(name)
  }
  const targets = [plan.charter, ...[...selected].map((name) => plan.agents.get(name)!)]
  for (const target of targets) ensureClean(target)
  const groups = new Map<
    string,
    { repo: CatalogSource; root: string; targets: InternalTarget[]; mandatory: boolean }
  >()
  for (const target of targets) {
    const key = `${target.repo}:${target.root}`
    const group = groups.get(key) ?? {
      repo: target.repo,
      root: target.root,
      targets: [],
      mandatory: false,
    }
    group.targets.push(target)
    if (target.absolute === plan.charter.absolute) group.mandatory = true
    groups.set(key, group)
  }
  const ordered = [...groups.values()].sort(
    (a, b) => Number(a.mandatory) - Number(b.mandatory) || a.repo.localeCompare(b.repo)
  )
  const gitResults: CleanupRepoResult[] = []
  for (const group of ordered) {
    const outcome = executeRepo(group.repo, group.root, group.targets, options.commitMessage)
    gitResults.push(outcome)
    if (!outcome.success)
      return {
        success: false,
        deletedRuns: false,
        gitResults,
        errors: [outcome.error ?? 'Git operation failed'],
        partial: gitResults.some((item) => item.success),
      }
  }
  let deletedRuns = false
  try {
    const teamsRoot = process.env.AGENT_TEAMS_DIR ?? '/data/agent-teams'
    const artifact = path.resolve(teamsRoot, charterName)
    const artifactRel = path.relative(path.resolve(teamsRoot), artifact)
    if (!isContainedRelative(artifactRel)) fail(409, 'Unsafe run artifact')
    if (fs.existsSync(artifact)) {
      const artifactStat = fs.lstatSync(artifact)
      if (artifactStat.isSymbolicLink() || !artifactStat.isDirectory()) fail(409, 'Unsafe run artifact')
      fs.rmSync(artifact, { recursive: true, force: true })
    }
    deletedRuns = true
  } catch (error) {
    return {
      success: false,
      deletedRuns: false,
      gitResults,
      errors: [error instanceof Error ? error.message : String(error)],
      partial: true,
    }
  }
  return { success: true, deletedRuns, gitResults, errors: [] }
}
