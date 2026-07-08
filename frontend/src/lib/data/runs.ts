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

function manifestToSummary(manifest: RunManifest): RunSummary {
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
    outcome: manifest.completed ? manifest.outcome : 'running',
    cost: manifest.usage?.total_cost,
    durationMs,
    memberCount: manifest.members?.length,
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
      const manifestPath = path.join(charterPath, runId, 'manifest.json')
      const manifest = readManifest(manifestPath)
      if (!manifest) continue
      summaries.push(manifestToSummary(manifest))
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
  const manifestPath = path.join(teamsDir, charter, runId, 'manifest.json')
  const manifest = readManifest(manifestPath)
  if (!manifest) return null

  const durationMs =
    manifest.completed && manifest.started
      ? new Date(manifest.completed).getTime() - new Date(manifest.started).getTime()
      : undefined

  return {
    ...manifest,
    outcome: manifest.completed ? manifest.outcome : 'running',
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
  const successCount = completed.filter((r) => r.outcome === 'success').length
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
      if (outcome === 'success') bucket.success++
      else if (outcome === 'error') bucket.error++
      else if (outcome === 'partial') bucket.partial++
      else bucket.running++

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
      const mp = path.join(charterPath, name, 'manifest.json')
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
