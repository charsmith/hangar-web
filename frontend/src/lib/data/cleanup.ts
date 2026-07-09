import 'server-only'
import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'
import yaml from 'js-yaml'
import { getChartersDirs, getAgentsDirs, getAgent } from './charters'
import { listRuns } from './runs'

function getTeamsDir() {
  return process.env.AGENT_TEAMS_DIR ?? '/data/agent-teams'
}

/**
 * Resolve the git root and repo-relative path for a file.
 *
 * In Docker, AGENTS_DIR and CHARTERS_DIR are read-only subdirectory mounts
 * (they have no .git). We map them to the writable full-repo mounts via
 * PI_AGENTS_REPO_DIR and HANGAR_DIR.
 *
 * On local dev, git discovery works directly.
 */
function resolveGitInfo(filePath: string): { gitRoot: string; relPath: string } | null {
  const piAgentsRepo = process.env.PI_AGENTS_REPO_DIR
  const hangarDir = process.env.HANGAR_DIR
  const agentsDir = (process.env.AGENTS_DIR ?? '/data/agents').replace(/\/$/, '')
  const chartersDir = (process.env.CHARTERS_DIR ?? '/data/charters').replace(/\/$/, '')

  const norm = filePath.replace(/\/$/, '')

  // Read-only agents subdir → map to full pi_agents repo
  if (piAgentsRepo && norm.startsWith(agentsDir + '/')) {
    return { gitRoot: piAgentsRepo, relPath: path.join('agents', path.basename(norm)) }
  }
  // Read-only charters subdir → map to full pi_agents repo
  if (piAgentsRepo && norm.startsWith(chartersDir + '/')) {
    return { gitRoot: piAgentsRepo, relPath: path.join('charters', path.basename(norm)) }
  }
  // File already inside the full pi_agents repo mount
  if (piAgentsRepo && norm.startsWith(piAgentsRepo + '/')) {
    return { gitRoot: piAgentsRepo, relPath: path.relative(piAgentsRepo, norm) }
  }
  // Hangar repo
  if (hangarDir && norm.startsWith(hangarDir + '/')) {
    return { gitRoot: hangarDir, relPath: path.relative(hangarDir, norm) }
  }

  // Local dev fallback: discover git root from the file's directory
  try {
    const dir = fs.statSync(filePath).isDirectory() ? filePath : path.dirname(filePath)
    const gitRoot = execSync(`git -C "${dir}" rev-parse --show-toplevel`, {
      encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
    return { gitRoot, relPath: path.relative(gitRoot, filePath) }
  } catch {
    return null
  }
}

/** All agent names referenced across all charters, grouped by charter name. */
function buildCharterAgentMap(): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  for (const dir of getChartersDirs()) {
    let files: string[]
    try { files = fs.readdirSync(dir) } catch { continue }
    for (const file of files) {
      if (!file.endsWith('.yaml') || file.includes('.bak.')) continue
      try {
        const raw = fs.readFileSync(path.join(dir, file), 'utf-8')
        const parsed = yaml.load(raw) as Record<string, unknown>
        const name = file.replace('.yaml', '')
        const agents = new Set<string>()
        for (const m of (parsed?.members as Record<string, unknown>[] | undefined) ?? []) {
          if (m.agent) agents.add(String(m.agent))
        }
        for (const s of (parsed?.steps as Record<string, unknown>[] | undefined) ?? []) {
          if (s.agent) agents.add(String(s.agent))
        }
        result.set(name, agents)
      } catch { /* skip malformed */ }
    }
  }
  return result
}

export interface AgentInfo {
  name: string
  filePath: string
  gitRoot: string | null
  repoRelPath: string | null
  repoName: string | null   // short name shown in UI (e.g. "pi_agents", "hangar")
  usedByOthers: string[]
}

export interface CharterFileInfo {
  filePath: string
  gitRoot: string | null
  repoRelPath: string | null
  repoName: string | null
}

export interface CharterDeletableInfo {
  runCount: number
  uniqueAgents: AgentInfo[]
  sharedAgents: AgentInfo[]
  charterFile: CharterFileInfo | null
}

function repoName(gitRoot: string | null): string | null {
  return gitRoot ? path.basename(gitRoot) : null
}

export function getCharterDeletableInfo(charterName: string): CharterDeletableInfo {
  const { total: runCount } = listRuns({ charter: charterName, limit: 1 })

  const charterAgentMap = buildCharterAgentMap()
  const targetAgents = charterAgentMap.get(charterName) ?? new Set<string>()

  const agentUsage = new Map<string, string[]>()
  for (const [charter, agents] of charterAgentMap) {
    if (charter === charterName) continue
    for (const agent of agents) {
      if (!agentUsage.has(agent)) agentUsage.set(agent, [])
      agentUsage.get(agent)!.push(charter)
    }
  }

  const uniqueAgents: AgentInfo[] = []
  const sharedAgents: AgentInfo[] = []

  for (const agentName of targetAgents) {
    const agentDef = getAgent(agentName)
    const filePath = agentDef?.filePath ?? ''
    const gitInfo = filePath ? resolveGitInfo(filePath) : null
    const usedByOthers = agentUsage.get(agentName) ?? []

    const info: AgentInfo = {
      name: agentName,
      filePath,
      gitRoot: gitInfo?.gitRoot ?? null,
      repoRelPath: gitInfo?.relPath ?? null,
      repoName: repoName(gitInfo?.gitRoot ?? null),
      usedByOthers,
    }
    if (usedByOthers.length === 0) uniqueAgents.push(info)
    else sharedAgents.push(info)
  }

  uniqueAgents.sort((a, b) => a.name.localeCompare(b.name))
  sharedAgents.sort((a, b) => a.name.localeCompare(b.name))

  // Charter YAML
  let charterFile: CharterFileInfo | null = null
  for (const dir of getChartersDirs()) {
    const fp = path.join(dir, `${charterName}.yaml`)
    if (fs.existsSync(fp)) {
      const gitInfo = resolveGitInfo(fp)
      charterFile = {
        filePath: fp,
        gitRoot: gitInfo?.gitRoot ?? null,
        repoRelPath: gitInfo?.relPath ?? null,
        repoName: repoName(gitInfo?.gitRoot ?? null),
      }
      break
    }
  }

  return { runCount, uniqueAgents, sharedAgents, charterFile }
}

export interface GitResult {
  repo: string
  success: boolean
  sha?: string
  error?: string
}

export interface CleanupOptions {
  deleteAgents: string[]
  deleteCharterYaml: boolean
  commitMessage: string
}

export interface CleanupResult {
  deletedRuns: boolean
  gitResults: GitResult[]
  errors: string[]
}

export function executeCleanup(charterName: string, options: CleanupOptions): CleanupResult {
  const { deleteAgents, deleteCharterYaml, commitMessage } = options
  const result: CleanupResult = { deletedRuns: false, gitResults: [], errors: [] }

  // 1. Delete run artifacts (not git-controlled)
  const runsDir = path.join(getTeamsDir(), charterName)
  try {
    if (fs.existsSync(runsDir)) {
      fs.rmSync(runsDir, { recursive: true, force: true })
      result.deletedRuns = true
    } else {
      result.deletedRuns = true // already gone
    }
  } catch (err) {
    result.errors.push(`Failed to delete runs: ${err}`)
    return result
  }

  if (deleteAgents.length === 0 && !deleteCharterYaml) return result

  // 2. Collect git-tracked files to remove, grouped by repo root
  const info = getCharterDeletableInfo(charterName)
  const allAgents = [...info.uniqueAgents, ...info.sharedAgents]
  const repoFiles = new Map<string, string[]>()  // gitRoot → [repoRelPath]

  for (const agentName of deleteAgents) {
    const agentInfo = allAgents.find((a) => a.name === agentName)
    if (!agentInfo?.gitRoot || !agentInfo.repoRelPath) {
      result.errors.push(`Agent "${agentName}": could not resolve git repo, skipped`)
      continue
    }
    if (!repoFiles.has(agentInfo.gitRoot)) repoFiles.set(agentInfo.gitRoot, [])
    repoFiles.get(agentInfo.gitRoot)!.push(agentInfo.repoRelPath)
  }

  if (deleteCharterYaml && info.charterFile?.gitRoot && info.charterFile.repoRelPath) {
    const root = info.charterFile.gitRoot
    if (!repoFiles.has(root)) repoFiles.set(root, [])
    repoFiles.get(root)!.push(info.charterFile.repoRelPath)
  }

  // 3. git rm + commit per repo
  for (const [gitRoot, files] of repoFiles) {
    const gitResult: GitResult = { repo: path.basename(gitRoot), success: false }
    try {
      const fileArgs = files.map((f) => `"${f}"`).join(' ')
      // Pass safe.directory so Docker containers (often running as root) can
      // operate on bind-mounted repos owned by a different UID.
      const safeDir = `-c safe.directory="${gitRoot}"`
      execSync(`git ${safeDir} -C "${gitRoot}" rm ${fileArgs}`, {
        encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'],
      })
      // Supply committer identity in case the container has no ~/.gitconfig.
      const identity = `-c user.name="Hangar Web" -c user.email="hangar@local"`
      const out = execSync(
        `git ${safeDir} ${identity} -C "${gitRoot}" commit -m "${commitMessage.replace(/"/g, '\\"')}"`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
      )
      gitResult.sha = out.match(/\[.+ ([a-f0-9]+)\]/)?.[1]
      gitResult.success = true
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err)
      // execSync includes stdout/stderr in the Error; extract the git error line.
      const gitMsg = raw.split('\n').find((l) => l.startsWith('error:') || l.startsWith('fatal:')) ?? raw
      gitResult.error = gitMsg
      result.errors.push(`Git (${path.basename(gitRoot)}): ${gitMsg}`)
    }
    result.gitResults.push(gitResult)
  }

  return result
}
