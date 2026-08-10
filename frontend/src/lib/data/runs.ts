import 'server-only'
import fs from 'fs'
import path from 'path'
import { assertSafeComponent, resolveExistingContainedPath, resolveRunDir, PathSafetyError } from './pathSafety'
import type { TaskLedger, TaskSubtask, StepStats, StepTimingSample, AssigneeStats } from '../types/task'
import { normalizeStepLabel } from '../utils/normalizeStepLabel'
import { getValidStartedTimestamp, isValidTimestamp } from '../utils/runTiming'
import { computeTaskProgress, buildLogicalTasks } from '../utils/retryChains'
import { getMemberSessionCosts } from './sessions'
import { deriveRunDurationBreakdown, type DurationIntervalInput } from '../utils/durationBreakdown'
import { buildDashboardDateBuckets, getDashboardWindowBounds } from '../utils/dashboardWindow'
import type {
  ChainRunStep,
  ComsEvent,
  CostByDay,
  DashboardStats,
  DisplayStatus,
  ListRunsOptions,
  PaginatedResponse,
  ProducerOutcome,
  RunDetail,
  RunManifest,
  RunMember,
  RunResult,
  ProjectSummary,
  RunSummary,
  RunsByCharter,
  RunsByDay,
  SessionData,
  TaskProgress,
  TeamState,
  DashboardWindow,
  RunDurationBreakdown,
} from '../types/run'

const TEAM_STATES = new Set<TeamState>([
  'starting',
  'running',
  'suspended',
  'completed',
  'failed',
  'killed',
])
const OUTCOMES = new Set<ProducerOutcome>([
  'success',
  'rejected',
  'completed',
  'error',
  'partial',
  'running',
  'delivery_failed',
  'merge_failed',
])
const STEP_STATES = new Set(['pending', 'running', 'stopped', 'waiting', 'done', 'error'])
const ACTIVE_THRESHOLD_MS = 45 * 60 * 1000
export const RUN_SNAPSHOT_TTL_MS = 1_000
export const ACTIVE_LIVE_COST_TTL_MS = 250
const BOUNDED_SIGNATURE_LIMIT = 512

export interface CollectedRun {
  charter: string
  runId: string
  runDir: string
  manifest: RunManifest
  summary: RunSummary
}

interface RunCollectionCache {
  root: string
  charter?: string
  createdAt: number
  signature: string
  signatureMode: 'metadata' | 'bounded'
  records: CollectedRun[]
  charterDirs: string[]
  liveCostAt: Map<string, number>
  grouped?: Map<string, RunSummary[]>
  filtered?: Map<string, CollectedRun[]>
}

const collectionDiagnostics = {
  traversals: 0,
  summaryMaterializations: 0,
  signatureChecks: 0,
  signatureMode: 'metadata' as 'metadata' | 'bounded',
}
const runCollectionCaches = new Map<string, RunCollectionCache>()
function collectionCacheKey(root: string, charter?: string): string {
  return `${root}:${charter === undefined ? 'all' : `charter:${charter}`}`
}

export function clearRunCollectionCache(): void {
  runCollectionCaches.clear()
}
export function getRunCollectionDiagnostics(): {
  traversals: number
  summaryMaterializations: number
  signatureChecks: number
  signatureMode: 'metadata' | 'bounded'
} {
  return { ...collectionDiagnostics }
}
export function resetRunCollectionDiagnostics(): void {
  collectionDiagnostics.traversals = 0
  collectionDiagnostics.summaryMaterializations = 0
  collectionDiagnostics.signatureChecks = 0
  collectionDiagnostics.signatureMode = 'metadata'
  runCollectionCaches.clear()
}

export function getTeamsDir(): string {
  return process.env.AGENT_TEAMS_DIR ?? '/data/agent-teams'
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseStep(value: unknown): ChainRunStep | null {
  if (
    !isRecord(value) ||
    typeof value.step !== 'number' ||
    !Number.isFinite(value.step) ||
    !nullableString(value.agent) ||
    !nullableString(value.model) ||
    typeof value.status !== 'string' ||
    !STEP_STATES.has(value.status)
  )
    return null
  if (value.output !== undefined && !nullableString(value.output)) return null
  if (value.cost !== undefined && value.cost !== null && typeof value.cost !== 'number') return null
  return {
    ...value,
    step: value.step,
    agent: value.agent,
    model: value.model,
    status: value.status as ChainRunStep['status'],
  } as ChainRunStep
}

function parseManifest(value: unknown): RunManifest | null {
  if (
    !isRecord(value) ||
    (value.kind !== 'team' && value.kind !== 'chain') ||
    typeof value.charter !== 'string' ||
    typeof value.run_id !== 'string' ||
    typeof value.task !== 'string' ||
    typeof value.started !== 'string'
  )
    return null
  if (value.completed !== undefined && !nullableString(value.completed)) return null
  if (
    value.outcome !== undefined &&
    value.outcome !== null &&
    (typeof value.outcome !== 'string' || !OUTCOMES.has(value.outcome as ProducerOutcome))
  )
    return null
  const completed = value.completed === undefined ? null : value.completed
  const outcome = value.outcome === undefined ? null : value.outcome
  if (value.kind === 'chain') {
    if (!Array.isArray(value.steps)) return null
    const steps = value.steps.map(parseStep)
    if (steps.some((step) => step === null)) return null
    if (value.cost !== undefined && value.cost !== null && typeof value.cost !== 'number')
      return null
    return {
      ...value,
      kind: 'chain',
      completed,
      outcome,
      cost: typeof value.cost === 'number' ? value.cost : null,
      steps: steps as ChainRunStep[],
    } as RunManifest
  }
  const teamState =
    typeof value.team_state === 'string' && TEAM_STATES.has(value.team_state as TeamState)
      ? (value.team_state as TeamState)
      : undefined
  const manifest = { ...value, kind: 'team', completed, outcome } as Record<string, unknown>
  if (teamState) manifest.team_state = teamState
  else delete manifest.team_state
  if (manifest.resumed_at !== undefined && typeof manifest.resumed_at !== 'string') {
    delete manifest.resumed_at
  }
  return manifest as unknown as RunManifest
}

function readManifest(filePath: string): RunManifest | null {
  try {
    return parseManifest(JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown)
  } catch {
    return null
  }
}
export function readRunManifest(runDir: string): RunManifest | null {
  const current = readManifest(path.join(runDir, 'session', 'manifest.json'))
  return current ?? readManifest(path.join(runDir, 'manifest.json'))
}
function observedTeamCost(manifest: RunManifest, runDir: string): number | undefined {
  if (manifest.kind !== 'team') return undefined
  const sessionDir = resolveSessionDir(runDir)
  const sessionManifestPath = path.join(sessionDir, 'manifest.json')
  let sessionMembers: RunMember[] | null = null
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(sessionManifestPath, 'utf8'))
    if (isRecord(parsed) && Array.isArray(parsed.members)) sessionMembers = parsed.members as RunMember[]
  } catch { /* session manifest is optional */ }
  // A run's root manifest is authoritative when the session manifest has not
  // been written yet (common while a team is active).
  if (!sessionMembers && manifest.members) sessionMembers = manifest.members

  const fallback = new Map<string, number>()
  for (const entry of manifest.usage?.per_agent ?? []) {
    const value = entry.usage?.cost ?? entry.cost
    const identity = entry.cname ?? entry.agent
    if (identity && typeof value === 'number' && Number.isFinite(value) && value >= 0)
      fallback.set(identity, Math.max(fallback.get(identity) ?? 0, value))
  }
  if (sessionMembers) {
    const sessionCosts = getMemberSessionCosts({ members: sessionMembers }, sessionDir)
    let total = 0
    let usable = false
    for (const member of sessionMembers) {
      const identity = member.cname ?? member.agent
      const sessionValue = sessionCosts.get(identity)
      if (sessionValue !== undefined) { total += sessionValue; usable = true }
      else {
        const value = member.usage?.cost ?? fallback.get(identity)
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) { total += value; usable = true }
      }
    }
    if (usable) return total
  }
  const totalCost = manifest.usage?.total_cost
  if (typeof totalCost === 'number' && Number.isFinite(totalCost) && totalCost >= 0) return totalCost
  if (fallback.size > 0) return [...fallback.values()].reduce((sum, value) => sum + value, 0)
  return undefined
}
function resolveSessionDir(runDir: string): string {
  const current = path.join(runDir, 'session')
  return fs.existsSync(current) ? current : runDir
}
function latestActivity(runDir: string): number {
  let latest = 0
  for (const name of ['coms.jsonl', 'blackboard.md', 'task-ledger.json', 'manifest.json']) {
    try {
      latest = Math.max(latest, fs.statSync(path.join(resolveSessionDir(runDir), name)).mtimeMs)
    } catch {
      /* optional */
    }
  }
  return latest
}

export function resolveDisplayStatus(
  manifest: RunManifest,
  runDir: string,
  nowMs = Date.now()
): DisplayStatus {
  if (manifest.kind === 'team' && manifest.team_state) {
    if (manifest.team_state === 'running' || manifest.team_state === 'starting') {
      const activity = latestActivity(runDir)
      if (activity > 0 && nowMs - activity > ACTIVE_THRESHOLD_MS) return 'failed'
    }
    return manifest.team_state
  }
  if (manifest.outcome === 'success' || manifest.outcome === 'completed') return 'completed'
  if (manifest.outcome === 'error' || manifest.outcome === 'delivery_failed') return 'failed'
  if (manifest.outcome === 'merge_failed') return 'partial'
  if (manifest.outcome === 'running') return 'running'
  if (manifest.outcome === 'partial' || manifest.outcome === 'rejected') return manifest.outcome
  const session = resolveSessionDir(runDir)
  try {
    if (fs.readFileSync(path.join(session, 'info.md'), 'utf8').includes('**Completed:**'))
      return 'partial'
  } catch {
    /* optional */
  }
  if (fs.existsSync(path.join(runDir, 'output.md'))) return 'partial'
  const activity = latestActivity(runDir)
  if (activity > 0 && nowMs - activity < ACTIVE_THRESHOLD_MS) return 'running'
  return nowMs - Date.parse(manifest.started) > 30 * 60 * 1000 ? 'failed' : 'running'
}

export function resolveRunResult(
  outcome: ProducerOutcome | null,
  status: DisplayStatus
): RunResult {
  if (outcome === 'success' || outcome === 'completed') return 'success'
  if (outcome === 'rejected') return 'rejected'
  if (outcome === 'merge_failed') return 'partial'
  if (
    outcome === 'error' ||
    outcome === 'delivery_failed' ||
    status === 'failed' ||
    status === 'killed'
  )
    return 'failure'
  if (outcome === 'partial' || status === 'partial') return 'partial'
  return 'unknown'
}
export function isActiveStatus(status: DisplayStatus): boolean {
  return status === 'starting' || status === 'running'
}
export function getSuccessContribution(run: Pick<RunSummary, 'status' | 'result'>): {
  eligible: boolean
  successful: boolean
} {
  const eligible = !isActiveStatus(run.status) && run.status !== 'suspended'
  return { eligible, successful: eligible && run.result === 'success' }
}

function normalizeProjectCandidate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  // Metadata may come from Windows or POSIX producers. Normalize separators
  // before taking a POSIX basename, and ignore trailing separators.
  const normalized = value.trim().replace(/\\/g, '/').replace(/\/+$/g, '')
  const name = normalized ? path.posix.basename(normalized) : ''
  if (!name || name === '.' || name === '..' || name === '__none__' || name.length > 255) return undefined
  if ([...name].some((character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127)) return undefined
  return name
}

/** Resolve a project only from explicit target metadata, never from workDir or run IDs. */
function resolveProject(manifest: RunManifest, runDir: string): string | undefined {
  const worktrees: unknown[] = Array.isArray(manifest.worktrees) ? manifest.worktrees : []
  const records = worktrees.filter(isRecord)
  const candidates = [
    ...records.filter((item) => item.kind === 'target').map((item) => item.repoDir),
    ...records.filter((item) => item.kind === 'shared').map((item) => item.repoDir),
    ...records.filter((item) => item.kind !== 'target' && item.kind !== 'shared').map((item) => item.repoDir),
  ]
  for (const candidate of candidates) {
    const project = normalizeProjectCandidate(candidate)
    if (project !== undefined) return project
  }
  try {
    const launch = JSON.parse(fs.readFileSync(path.join(runDir, 'session', 'launch.json'), 'utf8')) as unknown
    if (isRecord(launch)) return normalizeProjectCandidate(launch.target_dir)
  } catch {
    /* optional */
  }
  return undefined
}

function normalizedCost(manifest: RunManifest): number | null {
  return manifest.kind === 'chain' ? manifest.cost : (manifest.usage?.total_cost ?? null)
}
function validElapsed(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Per-agent elapsed is a fallback estimate only; never read session JSONL here. */
function reportedMemberProcessingMs(manifest: RunManifest): number | undefined {
  if (manifest.kind !== 'team') return undefined
  const perAgent = manifest.usage?.per_agent ?? []
  const perAgentValues = new Map<string, number>()
  for (const entry of perAgent) {
    const cname = typeof entry.cname === 'string' ? entry.cname.trim() : ''
    const agent = typeof entry.agent === 'string' ? entry.agent.trim() : ''
    const identity = cname || agent
    if (!identity) continue
    const nested = entry.usage?.elapsedMs
    const legacy = entry.elapsedMs
    const value = validElapsed(nested) ? nested : validElapsed(legacy) ? legacy : undefined
    if (value !== undefined) perAgentValues.set(identity, Math.max(perAgentValues.get(identity) ?? 0, value))
  }
  if (perAgentValues.size > 0) return [...perAgentValues.values()].reduce((sum, value) => sum + value, 0)

  const memberValues = new Map<string, number>()
  for (const member of manifest.members ?? []) {
    const identity = (typeof member.cname === 'string' ? member.cname.trim() : '') ||
      (typeof member.agent === 'string' ? member.agent.trim() : '')
    const value = member.usage?.elapsedMs
    if (identity && validElapsed(value)) memberValues.set(identity, Math.max(memberValues.get(identity) ?? 0, value))
  }
  return memberValues.size > 0 ? [...memberValues.values()].reduce((sum, value) => sum + value, 0) : undefined
}

function taskProcessingIntervals(ledger: TaskLedger | null): DurationIntervalInput[] {
  if (!ledger) return []
  return ledger.subtasks.flatMap((subtask) => {
    // Completed attempts (including failed attempts and retries) are evidence.
    // Open running, pending, and skipped entries are not completed processing spans.
    if (subtask.status !== 'done' && subtask.status !== 'failed' && subtask.status !== 'running') return []
    if (!isValidTimestamp(subtask.started_at) || !isValidTimestamp(subtask.completed_at)) return []
    return [{ startedAt: subtask.started_at, completedAt: subtask.completed_at }]
  })
}

function toSummary(manifest: RunManifest, runDir: string, collectionRunId = manifest.run_id, nowMs = Date.now()): RunSummary {
  const status = resolveDisplayStatus(manifest, runDir, nowMs)
  const completed = manifest.completed
  const needsObservedCost = status === 'starting' || status === 'running' || status === 'failed' || status === 'killed'
  const observedCost = needsObservedCost ? observedTeamCost(manifest, runDir) : undefined
  const cost =
    status === 'starting' || status === 'running'
      ? null
      : status === 'failed' || status === 'killed'
        ? observedCost ?? normalizedCost(manifest)
        : normalizedCost(manifest)
  const activityMs = latestActivity(runDir)
  const lastActivityAt = activityMs > 0 ? new Date(activityMs).toISOString() : manifest.started

  // Compute taskProgress via getRunTaskLedger — handles V1, unversioned heuristics,
  // bare arrays, and stale-running normalisation consistently with the Tasks tab.
  let taskProgress: TaskProgress | undefined
  const ledger = getRunTaskLedger(manifest.charter, collectionRunId)
  if (ledger && ledger.subtasks.length > 0) {
    const progress = computeTaskProgress(ledger.subtasks)
    if (progress.total > 0) taskProgress = { ...progress, subtasks: ledger.subtasks.map((subtask) => ({ ...subtask })) }
  }

  const processingIntervals = taskProcessingIntervals(ledger)
  const durationBreakdown: RunDurationBreakdown = deriveRunDurationBreakdown({
    status,
    started: manifest.started,
    completed,
    nowMs,
    processingIntervals,
    reportedProcessingMs: processingIntervals.length === 0 ? reportedMemberProcessingMs(manifest) : undefined,
  })
  const project = resolveProject(manifest, runDir)
  const result: RunSummary = {
    charter: manifest.charter,
    kind: manifest.kind,
    run_id: manifest.run_id,
    task: manifest.task,
    started: manifest.started,
    lastActivityAt,
    completed,
    outcome: manifest.outcome,
    ...(manifest.kind === 'team' && manifest.team_state ? { team_state: manifest.team_state } : {}),
    status,
    result: resolveRunResult(manifest.outcome, status),
    cost,
    ...(isActiveStatus(status) && observedCost !== undefined ? { liveCost: observedCost } : {}),
    durationBreakdown,
    ...(durationBreakdown.wallClockMs !== null ? { durationMs: durationBreakdown.wallClockMs } : {}),
    memberCount: manifest.kind === 'team' ? manifest.members?.length : manifest.steps.length,
    ...(project !== undefined ? { project, targetDir: project } : {}),
  }
  if (taskProgress !== undefined) result.taskProgress = taskProgress
  return result
}

function signatureModeFor(count?: number): 'metadata' | 'bounded' {
  const requested = process.env.HANGAR_RUN_SIGNATURE_MODE
  if (requested === 'bounded') return 'bounded'
  return count !== undefined && count > BOUNDED_SIGNATURE_LIMIT ? 'bounded' : 'metadata'
}

function statSignature(filePath: string): string {
  try {
    const stat = fs.statSync(filePath)
    return `${filePath}:${stat.mtimeMs}:${stat.size}:${stat.isDirectory() ? 'd' : 'f'}`
  } catch {
    return `${filePath}:missing`
  }
}

function collectionSignature(cache: RunCollectionCache): string {
  collectionDiagnostics.signatureChecks++
  const parts = [statSignature(cache.root), statSignature(path.dirname(cache.root))]
  for (const charterDir of cache.charterDirs) parts.push(statSignature(charterDir))
  const records = cache.signatureMode === 'bounded'
    ? cache.records.slice(0, BOUNDED_SIGNATURE_LIMIT)
    : cache.records
  for (const record of records) {
    parts.push(statSignature(record.runDir))
    const sessionDir = resolveSessionDir(record.runDir)
    for (const file of ['manifest.json', 'coms.jsonl', 'blackboard.md', 'task-ledger.json', 'launch.json'])
      parts.push(statSignature(path.join(sessionDir, file)))
    if (sessionDir !== record.runDir) parts.push(statSignature(path.join(record.runDir, 'manifest.json')))
  }
  return parts.join('|')
}

function collectRunSnapshot(root: string, selectedCharter?: string): RunCollectionCache {
  collectionDiagnostics.traversals++
  const records: CollectedRun[] = []
  const charterDirs: string[] = []
  let charterNames: string[] = []
  if (selectedCharter !== undefined) {
    try { assertSafeComponent(selectedCharter, 'charter'); charterNames = [selectedCharter] } catch { charterNames = [] }
  } else {
    try { charterNames = fs.readdirSync(root) } catch { charterNames = [] }
  }
  for (const charter of charterNames) {
    const charterDir = path.join(root, charter)
    charterDirs.push(charterDir)
    let runNames: string[] = []
    try {
      if (!fs.statSync(charterDir).isDirectory()) continue
      runNames = fs.readdirSync(charterDir)
    } catch { continue }
    for (const runName of runNames) {
      let runDir: string
      try { runDir = resolveRunDir(root, charter, runName) } catch { continue }
      const manifest = readRunManifest(runDir)
      const sameRun = manifest && manifest.charter === charter &&
        (manifest.run_id === runName || (/^\d+$/.test(manifest.run_id) && /^\d+$/.test(runName) && Number(manifest.run_id) === Number(runName)))
      if (!sameRun || !manifest) continue
      collectionDiagnostics.summaryMaterializations++
      records.push({ charter, runId: runName, runDir, manifest, summary: toSummary(manifest, runDir, runName) })
    }
  }
  records.sort((a, b) => {
    const diff = Date.parse(b.summary.lastActivityAt) - Date.parse(a.summary.lastActivityAt)
    return diff !== 0 ? diff : Date.parse(b.summary.started) - Date.parse(a.summary.started)
  })
  const effectiveMode = signatureModeFor(records.length)
  const cache: RunCollectionCache = {
    root,
    ...(selectedCharter !== undefined ? { charter: selectedCharter } : {}),
    createdAt: Date.now(),
    signature: '',
    signatureMode: effectiveMode,
    records,
    charterDirs,
    liveCostAt: new Map(),
    filtered: new Map(),
  }
  // toSummary evaluates live cost for active teams while materializing the
  // snapshot. Mark those observations as fresh so the first cache handoff does
  // not immediately reread every member JSONL file.
  for (const record of records) {
    if (record.manifest.kind === 'team' && isActiveStatus(record.summary.status) && record.summary.liveCost !== undefined)
      cache.liveCostAt.set(record.runDir, cache.createdAt)
  }
  cache.signature = collectionSignature(cache)
  collectionDiagnostics.signatureMode = effectiveMode
  return cache
}

function refreshLiveCosts(cache: RunCollectionCache, now: number): void {
  for (const record of cache.records) {
    if (!isActiveStatus(record.summary.status) || record.manifest.kind !== 'team') continue
    const previous = cache.liveCostAt.get(record.runDir)
    if (previous !== undefined && now - previous < ACTIVE_LIVE_COST_TTL_MS) continue
    const observed = observedTeamCost(record.manifest, record.runDir)
    if (observed !== undefined) {
      record.summary.liveCost = observed
      record.summary.cost = null
    }
    cache.liveCostAt.set(record.runDir, now)
  }
}

function getRunSnapshot(selectedCharter?: string): RunCollectionCache {
  const root = getTeamsDir()
  const now = Date.now()
  const key = collectionCacheKey(root, selectedCharter)
  const cached = runCollectionCaches.get(key)
  if (cached) {
    const signature = collectionSignature(cached)
    if (signature === cached.signature && now - cached.createdAt < RUN_SNAPSHOT_TTL_MS) {
      refreshLiveCosts(cached, now)
      return cached
    }
  }
  // A valid all-scope snapshot can satisfy a filtered request without another
  // filesystem traversal. If it is absent/stale, collect only the selected
  // charter rather than scanning every sibling charter.
  if (selectedCharter !== undefined) {
    const allKey = collectionCacheKey(root)
    const all = runCollectionCaches.get(allKey)
    if (all) {
      const signature = collectionSignature(all)
      if (signature === all.signature && now - all.createdAt < RUN_SNAPSHOT_TTL_MS) {
        refreshLiveCosts(all, now)
        return all
      }
    }
  }
  const snapshot = collectRunSnapshot(root, selectedCharter)
  runCollectionCaches.set(key, snapshot)
  refreshLiveCosts(snapshot, now)
  return snapshot
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function collectRunRecords(options: { charter?: string } = {}): CollectedRun[] {
  const cache = getRunSnapshot(options.charter)
  if (options.charter === undefined || cache.charter === options.charter) return cloneValue(cache.records)
  const key = options.charter
  const filtered = cache.filtered?.get(key) ?? cache.records.filter((record) => record.charter === key)
  cache.filtered?.set(key, filtered)
  return cloneValue(filtered)
}

export function getGroupedRunSummaries(): Map<string, RunSummary[]> {
  const cache = getRunSnapshot()
  if (!cache.grouped) {
    cache.grouped = new Map<string, RunSummary[]>()
    for (const record of cache.records) {
      const runs = cache.grouped.get(record.charter) ?? []
      runs.push(record.summary)
      cache.grouped.set(record.charter, runs)
    }
  }
  return cache.grouped
}

export function collectAllRuns(): RunSummary[] {
  return cloneValue(getRunSnapshot().records.map((record) => record.summary))
}
export function listRunsPage(options: ListRunsOptions = {}): PaginatedResponse<RunSummary> {
  const page = options.page ?? 1
  const pageSize = options.page_size ?? 50
  let items = options.charter
    ? collectRunRecords({ charter: options.charter }).map((record) => record.summary)
    : collectAllRuns()
  if (options.project !== undefined) {
    items = items.filter((run) => options.project === null ? run.project === undefined : run.project === options.project)
  }
  if (options.status) items = items.filter((run) => run.status === options.status)
  if (options.search) {
    const query = options.search.toLowerCase()
    items = items.filter((run) =>
      run.task.toLowerCase().includes(query) ||
      run.run_id.toLowerCase().includes(query) ||
      run.charter.toLowerCase().includes(query) ||
      (run.project ?? 'Unassigned').toLowerCase().includes(query)
    )
  }
  const total = items.length
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    page_size: pageSize,
  }
}

function validStarted(value: string): Date | undefined {
  if (!isValidTimestamp(value)) return undefined
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date : undefined
}

/** Aggregate project rows from the already collected run snapshot. */
export function listProjectsPage(options: { page?: number; page_size?: number } = {}): PaginatedResponse<ProjectSummary> {
  const page = options.page ?? 1
  const pageSize = options.page_size ?? 50
  const records = getRunSnapshot().records
  const groups = new Map<string | null, { runs: RunSummary[]; latest?: Date }>()
  for (const record of records) {
    const project = record.summary.project ?? null
    const group = groups.get(project) ?? { runs: [] }
    group.runs.push(record.summary)
    const started = validStarted(record.summary.started)
    if (started && (!group.latest || started.getTime() > group.latest.getTime())) group.latest = started
    groups.set(project, group)
  }
  const items: ProjectSummary[] = [...groups].map(([project, group]) => {
    const contributions = group.runs.map(getSuccessContribution).filter((entry) => entry.eligible)
    const summary: ProjectSummary = {
      project,
      runCount: group.runs.length,
      activeRuns: group.runs.filter((run) => isActiveStatus(run.status)).length,
      successRate: contributions.length
        ? (contributions.filter((entry) => entry.successful).length * 100) / contributions.length
        : 0,
    }
    if (group.latest) summary.lastRun = group.latest.toISOString()
    return summary
  }).sort((a, b) => {
    const count = b.runCount - a.runCount
    if (count !== 0) return count
    if (a.project === null) return 1
    if (b.project === null) return -1
    return a.project.localeCompare(b.project)
  })
  const total = items.length
  return { items: cloneValue(items.slice((page - 1) * pageSize, page * pageSize)), total, page, page_size: pageSize }
}
export const listRuns = listRunsPage

export function getRun(charter: string, runId: string): RunDetail | null {
  let runDir: string
  try { runDir = resolveRunDir(getTeamsDir(), charter, runId) } catch (error) {
    if (error instanceof PathSafetyError) return null
    return null
  }
  const manifest = readRunManifest(runDir)
  if (manifest && (manifest.charter !== charter || manifest.run_id !== runId)) return null
  if (!manifest) return null
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { taskProgress: _tp, ...summary } = toSummary(manifest, runDir)
  return { ...manifest, ...summary } as RunDetail
}
export function getRunInput(charter: string, runId: string): string | null {
  try {
    return fs.readFileSync(resolveExistingContainedPath(resolveRunDir(getTeamsDir(), charter, runId), ['input.md']), 'utf8')
  } catch {
    return null
  }
}
export function getRunOutput(charter: string, runId: string): string | null {
  try {
    return fs.readFileSync(resolveExistingContainedPath(resolveRunDir(getTeamsDir(), charter, runId), ['output.md']), 'utf8')
  } catch {
    return null
  }
}

export function getStats(window: DashboardWindow = 14): DashboardStats {
  // Keep one captured current instant for both historical validation and global Active Now.
  const all = collectAllRuns()
  const now = new Date()
  const nowMs = now.getTime()
  const validRuns = all
    .map((run) => ({ run, timestamp: getValidStartedTimestamp(run.started, nowMs) }))
    .filter((entry): entry is { run: RunSummary; timestamp: number } => entry.timestamp !== null)
  const oldestStartedAtMs = validRuns.reduce<number | undefined>(
    (oldest, entry) => oldest === undefined ? entry.timestamp : Math.min(oldest, entry.timestamp),
    undefined,
  )
  const { start, end } = getDashboardWindowBounds(window, now, oldestStartedAtMs)
  const windowRuns = validRuns
    .filter((entry) => window === 'all' || (entry.timestamp >= start.getTime() && entry.timestamp < end.getTime()))
    .map((entry) => entry.run)
  const eligible = windowRuns.map(getSuccessContribution).filter((item) => item.eligible)
  const successes = eligible.filter((item) => item.successful).length
  const dates = buildDashboardDateBuckets(window, now, oldestStartedAtMs)
  const firstDate = dates[0]
  const dayMap = new Map<string, RunsByDay>()
  const costMap = new Map<string, number>()
  for (const date of dates) {
    dayMap.set(date, {
      date, starting: 0, running: 0, suspended: 0, completed: 0, failed: 0,
      killed: 0, partial: 0, rejected: 0, success: 0, error: 0, total: 0,
    })
    costMap.set(date, 0)
  }
  for (const entry of validRuns) {
    if (window !== 'all' && (entry.timestamp < start.getTime() || entry.timestamp >= end.getTime())) continue
    const actualDate = new Date(entry.timestamp).toISOString().slice(0, 10)
    const date = window === 'all' && firstDate !== undefined && actualDate < firstDate ? firstDate : actualDate
    const bucket = dayMap.get(date)
    if (!bucket) continue
    const run = entry.run
    if (run.status in bucket) bucket[run.status]++
    bucket.total++
    if (run.result === 'success') bucket.success++
    if (run.result === 'failure' || run.result === 'rejected') bucket.error++
    costMap.set(date, (costMap.get(date) ?? 0) + (run.cost ?? 0))
  }
  const recentByCharter = new Map<string, RunSummary[]>()
  for (const run of windowRuns) {
    recentByCharter.set(run.charter, [...(recentByCharter.get(run.charter) ?? []), run])
  }
  const runsByCharter: RunsByCharter[] = [...recentByCharter]
    .map(([charter, runs]) => {
      const contributions = runs.map(getSuccessContribution).filter((item) => item.eligible)
      return {
        charter, count: runs.length,
        successRate: contributions.length
          ? (contributions.filter((item) => item.successful).length * 100) / contributions.length : 0,
      }
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
  const todayDate = new Date(nowMs).toISOString().slice(0, 10)
  return {
    totalRuns: windowRuns.length,
    runsToday: windowRuns.filter((run) => new Date(getValidStartedTimestamp(run.started, nowMs) as number).toISOString().slice(0, 10) === todayDate).length,
    successRate: eligible.length ? (successes * 100) / eligible.length : 0,
    totalCost: windowRuns.reduce((sum, run) => sum + (run.cost ?? 0), 0),
    activeRuns: all.filter((run) => isActiveStatus(run.status)).length,
    runsByDay: dates.map((date) => dayMap.get(date) as RunsByDay),
    costByDay: dates.map((date): CostByDay => ({ date, cost: costMap.get(date) ?? 0 })),
    runsByCharter,
  }
}
export function getCharterRuns(charterName: string): RunSummary[] {
  return cloneValue(getGroupedRunSummaries().get(charterName) ?? [])
}
export function getCharterRunCount(charterName: string): number {
  return getCharterRuns(charterName).length
}

/** Read only the selected charter for detail pages; sibling charter manifests are untouched. */
export function getCharterLastRun(charterName: string): string | undefined {
  try { assertSafeComponent(charterName, 'charter') } catch { return undefined }
  const root = getTeamsDir()
  const charterDir = path.join(root, charterName)
  let runNames: string[]
  try {
    if (!fs.statSync(charterDir).isDirectory()) return undefined
    runNames = fs.readdirSync(charterDir)
  } catch { return undefined }
  const candidates: Array<{ lastActivityAt: string; started: string }> = []
  for (const runName of runNames) {
    try {
      const runDir = resolveRunDir(root, charterName, runName)
      const manifest = readRunManifest(runDir)
      if (!manifest || manifest.charter !== charterName) continue
      if (manifest.run_id !== runName &&
        !( /^\d+$/.test(manifest.run_id) && /^\d+$/.test(runName) && Number(manifest.run_id) === Number(runName))) continue
      const activityMs = latestActivity(runDir)
      candidates.push({
        lastActivityAt: activityMs > 0 ? new Date(activityMs).toISOString() : manifest.started,
        started: manifest.started,
      })
    } catch { /* ignore malformed/path-unsafe entries */ }
  }
  candidates.sort((a, b) => {
    const diff = Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt)
    return diff !== 0 ? diff : Date.parse(b.started) - Date.parse(a.started)
  })
  return candidates[0]?.lastActivityAt
}

export function getRunSession(charter: string, runId: string): SessionData | null {
  let runDir: string
  try { runDir = resolveRunDir(getTeamsDir(), charter, runId) } catch (error) { if (error instanceof PathSafetyError) return null; return null }
  const sessionDir = resolveSessionDir(runDir)
  try {
    if (!fs.statSync(sessionDir).isDirectory()) return null
  } catch {
    return null
  }
  const coms: ComsEvent[] = []
  try {
    for (const line of fs.readFileSync(path.join(sessionDir, 'coms.jsonl'), 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const value = JSON.parse(line) as unknown
        if (isRecord(value)) coms.push(value as unknown as ComsEvent)
      } catch {
        /* skip partial line */
      }
    }
  } catch {
    /* not created yet */
  }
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
  try {
    const runDir = resolveRunDir(getTeamsDir(), charter, runId)
    const sessionDir = resolveSessionDir(runDir)
    return fs.readFileSync(resolveExistingContainedPath(sessionDir, [`${file}.md`]), 'utf8')
  } catch {
    return null
  }
}
function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0
  const index = (p / 100) * (sortedValues.length - 1)
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return sortedValues[lower]
  const frac = index - lower
  return sortedValues[lower] * (1 - frac) + sortedValues[upper] * frac
}

// ── Task ledger — schema-version-aware parsing ───────────────────────────────────────────────────

const VALID_V1_STATUSES = new Set<string>(['pending', 'running', 'done', 'failed', 'skipped'])

const STATUS_MAP: Record<string, TaskSubtask['status']> = {
  done: 'done',
  complete: 'done',
  completed: 'done',
  complete_pass: 'done',
  completed_pass: 'done',
  completed_no_usable_response: 'done',
  failed: 'failed',
  blocked: 'failed',
  running: 'running',
  in_progress: 'running',
  dispatched: 'running',
  skipped: 'skipped',
  not_needed: 'skipped',
}

function normalizeStatus(raw: unknown): TaskSubtask['status'] {
  return (typeof raw === 'string' ? STATUS_MAP[raw] : undefined) ?? 'pending'
}

function firstStringOf(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string') return v
  }
  return undefined
}

function firstArray(...values: unknown[]): unknown[] | undefined {
  for (const v of values) {
    if (Array.isArray(v)) return v
  }
  return undefined
}

function normalizeUnversionedSubtask(value: unknown, index: number): TaskSubtask {
  const rec: Record<string, unknown> = isRecord(value) ? value : {}
  const id = typeof rec['id'] === 'string' ? rec['id'] : String(index)
  const step = firstStringOf(rec['step'], rec['name'], rec['title'], rec['scope']) ?? 'Step'
  const assignee = firstStringOf(rec['assignee'], rec['agent'], rec['role']) ?? 'unknown'
  const status = normalizeStatus(rec['status'])
  const result: TaskSubtask = { id, step, assignee, status }
  if (typeof rec['msg_id'] === 'string') result.msg_id = rec['msg_id']
  if (typeof rec['started_at'] === 'string') result.started_at = rec['started_at']
  if (typeof rec['completed_at'] === 'string') result.completed_at = rec['completed_at']
  if (typeof rec['retry_of'] === 'string') result.retry_of = rec['retry_of']
  if (typeof rec['wallDurationMs'] === 'number') result.wallDurationMs = rec['wallDurationMs']
  if (typeof rec['activeDurationMs'] === 'number') result.activeDurationMs = rec['activeDurationMs']
  if (rec['durationSource'] === 'task-ledger' || rec['durationSource'] === 'member-usage' || rec['durationSource'] === 'wall-clock') result.durationSource = rec['durationSource']
  return result
}

function normalizeUnversioned(raw: Record<string, unknown>): TaskLedger {
  const task = typeof raw['task'] === 'string' ? raw['task'] : ''
  const rawItems = firstArray(raw['subtasks'], raw['steps'], raw['tasks']) ?? []
  const subtasks = rawItems.map((item, i) => normalizeUnversionedSubtask(item, i))
  return { task, subtasks }
}

function validateV1Subtask(value: unknown): TaskSubtask | null {
  if (!isRecord(value)) return null
  if (typeof value['id'] !== 'string') return null
  if (typeof value['step'] !== 'string') return null
  if (typeof value['assignee'] !== 'string') return null
  if (typeof value['status'] !== 'string' || !VALID_V1_STATUSES.has(value['status'])) return null
  if (value['msg_id'] !== undefined && typeof value['msg_id'] !== 'string') return null
  if (value['started_at'] !== undefined && typeof value['started_at'] !== 'string') return null
  if (value['completed_at'] !== undefined && typeof value['completed_at'] !== 'string') return null
  if (value['retry_of'] !== undefined && typeof value['retry_of'] !== 'string') return null
  if (value['wallDurationMs'] !== undefined && typeof value['wallDurationMs'] !== 'number') return null
  if (value['activeDurationMs'] !== undefined && typeof value['activeDurationMs'] !== 'number') return null
  if (value['durationSource'] !== undefined && value['durationSource'] !== 'task-ledger' && value['durationSource'] !== 'member-usage' && value['durationSource'] !== 'wall-clock') return null
  const subtask: TaskSubtask = {
    id: value['id'] as string,
    step: value['step'] as string,
    assignee: value['assignee'] as string,
    status: value['status'] as TaskSubtask['status'],
  }
  if (typeof value['msg_id'] === 'string') subtask.msg_id = value['msg_id']
  if (typeof value['started_at'] === 'string') subtask.started_at = value['started_at']
  if (typeof value['completed_at'] === 'string') subtask.completed_at = value['completed_at']
  if (typeof value['retry_of'] === 'string') subtask.retry_of = value['retry_of']
  if (typeof value['wallDurationMs'] === 'number') subtask.wallDurationMs = value['wallDurationMs']
  if (typeof value['activeDurationMs'] === 'number') subtask.activeDurationMs = value['activeDurationMs']
  if (value['durationSource'] === 'task-ledger' || value['durationSource'] === 'member-usage' || value['durationSource'] === 'wall-clock') subtask.durationSource = value['durationSource']
  return subtask
}

export function getRunTaskLedger(charter: string, runId: string): TaskLedger | null {
  let raw: unknown
  try {
    const runDir = resolveRunDir(getTeamsDir(), charter, runId)
    const sessionDir = resolveSessionDir(runDir)
    raw = JSON.parse(fs.readFileSync(resolveExistingContainedPath(sessionDir, ['task-ledger.json']), 'utf8'))
  } catch {
    return null
  }
  // Bare array — coordinator wrote [{...}, {...}] instead of the schema object.
  // Treat the array itself as the subtasks list and apply unversioned heuristics.
  if (Array.isArray(raw)) {
    const subtasks = (raw as unknown[]).map((item, i) => normalizeUnversionedSubtask(item, i))
    return { task: '', subtasks }
  }

  if (!isRecord(raw)) return null

  const sv = raw['schema_version']

  if (sv === undefined) {
    // Unversioned legacy — apply heuristics
    return markStaleRunningSteps(normalizeUnversioned(raw))
  }

  if (sv === 1) {
    // V1 strict validation — attempt first.
    // If any subtask fails strict validation (coordinator used wrong field names
    // despite writing schema_version:1), fall back to heuristics rather than
    // returning null. A compliant V1 ledger is preferred; a non-compliant one
    // with schema_version:1 is still more useful than nothing.
    if (typeof raw['task'] === 'string' && Array.isArray(raw['subtasks'])) {
      const subtasks: TaskSubtask[] = []
      let allValid = true
      for (const item of raw['subtasks']) {
        const subtask = validateV1Subtask(item)
        if (subtask === null) { allValid = false; break }
        subtasks.push(subtask)
      }
      if (allValid) return markStaleRunningSteps({ task: raw['task'], subtasks })
    }
    // Fall back to heuristics for non-compliant schema_version:1 ledgers
    return markStaleRunningSteps(normalizeUnversioned(raw))
  }

  // Unknown schema_version (> 1 or unrecognised type) — refuse to parse
  return null
}

// Steps stuck in "running" for longer than this are considered abandoned.
// Covers crashed/orphaned runs where the coordinator never updated the ledger.
const STALE_RUNNING_THRESHOLD_MS = 6 * 60 * 60 * 1000 // 6 hours

function markStaleRunningSteps(ledger: TaskLedger): TaskLedger {
  const now = Date.now()
  const subtasks = ledger.subtasks.map((s) => {
    if (s.status !== 'running') return s
    if (!s.started_at) return s
    const age = now - Date.parse(s.started_at)
    if (age > STALE_RUNNING_THRESHOLD_MS) return { ...s, status: 'failed' as const }
    return s
  })
  return { ...ledger, subtasks }
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export function getCharterStepStats(charter: string): import('../types/task').CharterStats {
  const charterDir = path.join(getTeamsDir(), charter)
  let runNames: string[] = []
  try {
    runNames = fs.readdirSync(charterDir)
  } catch {
    return { stepStats: {}, assigneeStats: {}, runMedianMs: null }
  }
  const stepAccumulator    = new Map<string, StepTimingSample[]>()
  const assigneeAccumulator = new Map<string, StepTimingSample[]>()
  for (const runName of runNames) {
    let runDir: string
    try { runDir = resolveRunDir(getTeamsDir(), charter, runName); if (!fs.statSync(runDir).isDirectory()) continue } catch (error) { if (error instanceof PathSafetyError) continue; continue }
    const ledger = getRunTaskLedger(charter, runName)
    if (!ledger) continue
    for (const component of buildLogicalTasks(ledger.subtasks)) {
      if (component.status !== 'done') continue
      const subtask = component.representative
      if (!isValidTimestamp(subtask.started_at) || !isValidTimestamp(subtask.completed_at)) continue
      const wallDurationMs = Date.parse(subtask.completed_at) - Date.parse(subtask.started_at)
      if (!Number.isFinite(wallDurationMs) || wallDurationMs < 0) continue
      const activeValid = typeof subtask.activeDurationMs === 'number' && Number.isFinite(subtask.activeDurationMs) && subtask.activeDurationMs >= 0 && typeof subtask.wallDurationMs === 'number' && Number.isFinite(subtask.wallDurationMs) && subtask.wallDurationMs > 0 && subtask.activeDurationMs <= subtask.wallDurationMs
      const durationMs = activeValid ? subtask.activeDurationMs as number : wallDurationMs
      const durationSource = activeValid ? (subtask.durationSource === 'member-usage' ? 'member-usage' : 'task-ledger') : 'wall-clock'
      const sample: StepTimingSample = { durationMs, runId: runName, completedAt: subtask.completed_at, wallDurationMs: activeValid ? subtask.wallDurationMs : wallDurationMs, ...(activeValid ? { activeDurationMs: subtask.activeDurationMs } : {}), durationSource }
      const normalizedStep = normalizeStepLabel(subtask.step)
      const stepSamples = stepAccumulator.get(normalizedStep) ?? []
      stepSamples.push(sample)
      stepAccumulator.set(normalizedStep, stepSamples)
      const assigneeSamples = assigneeAccumulator.get(subtask.assignee) ?? []
      assigneeSamples.push(sample)
      assigneeAccumulator.set(subtask.assignee, assigneeSamples)
    }
  }
  const stepStats: StepStats = {}
  for (const [step, samples] of stepAccumulator) {
    const sorted = [...samples].sort((a, b) => a.durationMs - b.durationMs)
    const durations = sorted.map((s) => s.durationMs)
    const medianMs = percentile(durations, 50)
    const p75Ms = percentile(durations, 75)
    stepStats[step] = { samples, medianMs, p75Ms, slowThresholdMs: medianMs * 2 }
  }

  const assigneeStats: AssigneeStats = {}
  for (const [assignee, samples] of assigneeAccumulator) {
    const sorted = [...samples].sort((a, b) => a.durationMs - b.durationMs)
    const durations = sorted.map((s) => s.durationMs)
    assigneeStats[assignee] = { samples, medianMs: percentile(durations, 50) }
  }

  // Compute median total run duration from completed runs
  const runDurations: number[] = []
  for (const runName of runNames) {
    let runDir: string
    try { runDir = resolveRunDir(getTeamsDir(), charter, runName) } catch (error) { if (error instanceof PathSafetyError) continue; continue }
    const manifest = readRunManifest(runDir)
    if (manifest?.charter !== charter || manifest?.completed === undefined || manifest.started === undefined) continue
    if (isValidTimestamp(manifest.completed) && isValidTimestamp(manifest.started)) {
      const ms = Date.parse(manifest.completed) - Date.parse(manifest.started)
      if (Number.isFinite(ms) && ms >= 0) runDurations.push(ms)
    }
  }
  runDurations.sort((a, b) => a - b)
  const runMedianMs = runDurations.length >= 2 ? median(runDurations) : null

  return { stepStats, assigneeStats, runMedianMs }
}
