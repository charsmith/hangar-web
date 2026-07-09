import 'server-only'
import fs from 'fs'
import path from 'path'
import { format, parseISO, isToday, subDays, startOfDay } from 'date-fns'
import type {
  RunManifest,
  RunSummary,
  RunDetail,
  DashboardStats,
  PaginatedRuns,
  ListRunsOptions,
  RunsByDay,
  CostByDay,
  RunsByCharter,
  ComsEvent,
  SessionData,
} from '../types/run'

function getTeamsDir(): string {
  return process.env.AGENT_TEAMS_DIR ?? '/data/agent-teams'
}

function readManifest(manifestPath: string): RunManifest | null {
  try {
    const raw = fs.readFileSync(manifestPath, 'utf-8')
    return JSON.parse(raw) as RunManifest
  } catch {
    return null
  }
}

/**
 * Resolve the manifest path for a run directory.
 * Newer runs store it under session/manifest.json; older ones at the root.
 */
function resolveManifestPath(runDir: string): string {
  const sessionPath = path.join(runDir, 'session', 'manifest.json')
  if (fs.existsSync(sessionPath)) return sessionPath
  return path.join(runDir, 'manifest.json')
}

/**
 * Resolve the session directory (where coms.jsonl, blackboard.md etc live).
 * Newer runs: runDir/session/   Older runs: runDir/
 */
function resolveSessionDir(runDir: string): string {
  const sessionPath = path.join(runDir, 'session')
  return fs.existsSync(sessionPath) ? sessionPath : runDir
}

/**
 * Return the mtime of the most recently written file in the session dir.
 * These files are written frequently during active runs (coms, blackboard, ledger).
 */
function latestSessionActivityMs(runDir: string): number {
  const sessionDir = resolveSessionDir(runDir)
  const candidates = [
    path.join(sessionDir, 'coms.jsonl'),
    path.join(sessionDir, 'blackboard.md'),
    path.join(sessionDir, 'task-ledger.json'),
    path.join(sessionDir, 'manifest.json'),
  ]
  let latest = 0
  for (const f of candidates) {
    try {
      const mtime = fs.statSync(f).mtimeMs
      if (mtime > latest) latest = mtime
    } catch { /* file absent */ }
  }
  return latest
}

/** Detect a run's effective outcome, handling manifests that were never finalized. */
function resolveOutcome(
  manifest: RunManifest,
  runDir: string
): RunManifest['outcome'] | 'running' {
  // If completed + outcome are both set, trust the manifest entirely
  if (manifest.completed && manifest.outcome) return manifest.outcome

  // Explicit outcome without completed timestamp — trust it (e.g. 'rejected')
  if (manifest.outcome) return manifest.outcome

  // Check session/info.md for a Completed line (written by pi even if manifest wasn't finalized)
  const sessionDir = resolveSessionDir(runDir)
  try {
    const infoPath = path.join(sessionDir, 'info.md')
    if (fs.existsSync(infoPath) && fs.readFileSync(infoPath, 'utf-8').includes('**Completed:**')) {
      return 'partial'
    }
  } catch { /* ignore */ }

  // output.md present → coordinator finished writing results
  if (fs.existsSync(path.join(runDir, 'output.md'))) return 'partial'

  // Recent session file activity → still running, regardless of how long it's been
  const ACTIVE_THRESHOLD_MS = 45 * 60 * 1000  // 45 minutes of silence = not active
  const lastActivity = latestSessionActivityMs(runDir)
  const activityAgeMs = Date.now() - lastActivity
  if (lastActivity > 0 && activityAgeMs < ACTIVE_THRESHOLD_MS) return 'running'

  // No recent activity. If the run is old enough, call it abandoned.
  const startAgeMs = Date.now() - new Date(manifest.started).getTime()
  if (startAgeMs > 30 * 60 * 1000) return 'error'  // > 30 min old with no recent writes

  return 'running'  // young run still getting started
}

/** Extract the human-readable target repo name from worktrees or workDir. */
function resolveTargetDir(manifest: RunManifest): string | undefined {
  const wts = manifest.worktrees ?? []
  // Prefer the explicit 'target' worktree, then 'shared', then first available
  const wt =
    wts.find((w) => w.kind === 'target' && w.repoDir) ??
    wts.find((w) => w.kind === 'shared' && w.repoDir) ??
    wts.find((w) => w.repoDir)
  const dir = wt?.repoDir
  return dir ? path.basename(dir) : undefined
}

function manifestToSummary(manifest: RunManifest, runDir: string): RunSummary {
  const durationMs =
    manifest.completed && manifest.started
      ? new Date(manifest.completed).getTime() - new Date(manifest.started).getTime()
      : undefined

  return {
    charter: manifest.charter,
    kind: manifest.kind,
    run_id: manifest.run_id,
    task: manifest.task,
    started: manifest.started,
    completed: manifest.completed,
    outcome: resolveOutcome(manifest, runDir),
    cost: manifest.usage?.total_cost,
    durationMs,
    memberCount: manifest.members?.length,
    targetDir: resolveTargetDir(manifest),
  }
}

/** Walk AGENT_TEAMS_DIR and collect all run summaries. */
function collectAllRuns(): RunSummary[] {
  const teamsDir = getTeamsDir()
  const summaries: RunSummary[] = []

  let charters: string[]
  try {
    charters = fs.readdirSync(teamsDir)
  } catch {
    return []
  }

  for (const charter of charters) {
    const charterPath = path.join(teamsDir, charter)
    try {
      const stat = fs.statSync(charterPath)
      if (!stat.isDirectory()) continue
    } catch {
      continue
    }

    let runs: string[]
    try {
      runs = fs.readdirSync(charterPath)
    } catch {
      continue
    }

    for (const runId of runs) {
      const runDir = path.join(charterPath, runId)
      const manifestPath = resolveManifestPath(runDir)
      const manifest = readManifest(manifestPath)
      if (!manifest) continue
      summaries.push(manifestToSummary(manifest, runDir))
    }
  }

  // Sort newest first
  summaries.sort((a, b) => new Date(b.started).getTime() - new Date(a.started).getTime())
  return summaries
}

export function listRuns(options: ListRunsOptions = {}): PaginatedRuns {
  const { charter, limit = 50, offset = 0, search, outcome } = options

  let runs = collectAllRuns()

  if (charter) {
    runs = runs.filter((r) => r.charter === charter)
  }

  if (outcome) {
    runs = runs.filter((r) => (r.outcome ?? 'running') === outcome)
  }

  if (search) {
    const q = search.toLowerCase()
    runs = runs.filter(
      (r) =>
        r.task.toLowerCase().includes(q) ||
        r.run_id.toLowerCase().includes(q) ||
        r.charter.toLowerCase().includes(q)
    )
  }

  const total = runs.length
  const page = runs.slice(offset, offset + limit)

  return { runs: page, total, limit, offset }
}

export function getRun(charter: string, runId: string): RunDetail | null {
  const teamsDir = getTeamsDir()
  const runDir = path.join(teamsDir, charter, runId)
  const manifestPath = resolveManifestPath(runDir)
  const manifest = readManifest(manifestPath)
  if (!manifest) return null

  const durationMs =
    manifest.completed && manifest.started
      ? new Date(manifest.completed).getTime() - new Date(manifest.started).getTime()
      : undefined

  return {
    ...manifest,
    outcome: resolveOutcome(manifest, runDir),
    cost: manifest.usage?.total_cost ?? 0,
    durationMs,
  }
}

export function getRunInput(charter: string, runId: string): string | null {
  const teamsDir = getTeamsDir()
  const filePath = path.join(teamsDir, charter, runId, 'input.md')
  try {
    return fs.readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }
}

export function getRunOutput(charter: string, runId: string): string | null {
  const teamsDir = getTeamsDir()
  const filePath = path.join(teamsDir, charter, runId, 'output.md')
  try {
    return fs.readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }
}

export function getStats(): DashboardStats {
  const allRuns = collectAllRuns()

  const now = new Date()
  const totalRuns = allRuns.length
  const runsToday = allRuns.filter((r) => isToday(parseISO(r.started))).length
  const activeRuns = allRuns.filter((r) => r.outcome === 'running').length

  const completed = allRuns.filter((r) => r.outcome && r.outcome !== 'running')
  const successCount = completed.filter((r) => r.outcome === 'success' || r.outcome === 'completed').length
  const successRate = completed.length > 0 ? (successCount / completed.length) * 100 : 0
  const totalCost = allRuns.reduce((acc, r) => acc + (r.cost ?? 0), 0)

  // Build per-day buckets for the last 14 days
  const days = 14
  const dayMap = new Map<string, RunsByDay>()
  for (let i = days - 1; i >= 0; i--) {
    const d = format(startOfDay(subDays(now, i)), 'yyyy-MM-dd')
    dayMap.set(d, { date: d, success: 0, error: 0, partial: 0, running: 0, total: 0 })
  }

  const costMap = new Map<string, number>()
  Array.from(dayMap.keys()).forEach((date) => costMap.set(date, 0))

  for (const run of allRuns) {
    const d = format(parseISO(run.started), 'yyyy-MM-dd')
    const bucket = dayMap.get(d)
    if (bucket) {
      bucket.total++
      const outcome = run.outcome ?? 'running'
      if (outcome === 'success' || outcome === 'completed') bucket.success++
      else if (outcome === 'error' || outcome === 'rejected') bucket.error++
      else if (outcome === 'partial') bucket.partial++
      else if (outcome === 'running') bucket.running++
      // unknown outcomes are silently ignored rather than counted as running

      costMap.set(d, (costMap.get(d) ?? 0) + (run.cost ?? 0))
    }
  }

  const runsByDay: RunsByDay[] = Array.from(dayMap.values())
  const costByDay: CostByDay[] = Array.from(costMap.entries()).map(([date, cost]) => ({
    date,
    cost,
  }))

  // Top 10 charters by run count (last 30 days)
  const cutoff = subDays(now, 30)
  const recentRuns = allRuns.filter((r) => parseISO(r.started) >= cutoff)
  const charterCounts = new Map<string, { total: number; success: number }>()
  for (const run of recentRuns) {
    const prev = charterCounts.get(run.charter) ?? { total: 0, success: 0 }
    prev.total++
    if (run.outcome === 'success') prev.success++
    charterCounts.set(run.charter, prev)
  }
  const runsByCharter: RunsByCharter[] = Array.from(charterCounts.entries())
    .map(([charter, { total, success }]) => ({
      charter,
      count: total,
      successRate: total > 0 ? (success / total) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  return {
    totalRuns,
    runsToday,
    successRate,
    totalCost,
    activeRuns,
    runsByDay,
    costByDay,
    runsByCharter,
  }
}

export function getCharterRunCount(charterName: string): number {
  const teamsDir = getTeamsDir()
  const charterPath = path.join(teamsDir, charterName)
  try {
    return fs.readdirSync(charterPath).filter((name) => {
      const runDir = path.join(charterPath, name)
      const mp = resolveManifestPath(runDir)
      return fs.existsSync(mp)
    }).length
  } catch {
    return 0
  }
}

export function getCharterLastRun(charterName: string): string | undefined {
  const { runs } = listRuns({ charter: charterName, limit: 1 })
  return runs[0]?.started
}

// --- Session data ---

export function getRunSession(charter: string, runId: string): SessionData | null {
  const teamsDir = getTeamsDir()
  const runDir = path.join(teamsDir, charter, runId)
  const sessionDir = resolveSessionDir(runDir)

  const comsPath = path.join(sessionDir, 'coms.jsonl')
  if (!fs.existsSync(comsPath)) return null

  let coms: ComsEvent[] = []
  try {
    coms = fs
      .readFileSync(comsPath, 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ComsEvent)
  } catch { /* ignore malformed lines */ }

  return {
    coms,
    hasBlackboard: fs.existsSync(path.join(sessionDir, 'blackboard.md')),
    hasInfo: fs.existsSync(path.join(sessionDir, 'info.md')),
    hasTaskLedger: fs.existsSync(path.join(sessionDir, 'task-ledger.json')),
  }
}

export function getRunSessionMd(
  charter: string,
  runId: string,
  file: 'blackboard' | 'info' | 'setup'
): string | null {
  const teamsDir = getTeamsDir()
  const runDir = path.join(teamsDir, charter, runId)
  const sessionDir = resolveSessionDir(runDir)
  const filePath = path.join(sessionDir, `${file}.md`)
  try {
    return fs.readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }
}

export function getRunTaskLedger(charter: string, runId: string): unknown {
  const teamsDir = getTeamsDir()
  const runDir = path.join(teamsDir, charter, runId)
  const sessionDir = resolveSessionDir(runDir)
  const filePath = path.join(sessionDir, 'task-ledger.json')
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
  } catch {
    return null
  }
}
