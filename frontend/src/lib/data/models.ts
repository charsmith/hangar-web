import 'server-only'
import { normalizeModelName } from '../utils/normalizeModel'
import { collectRunRecords, type CollectedRun } from './runs'
import { buildDashboardDateBuckets, getDashboardWindowBounds } from '../utils/dashboardWindow'
import { getValidStartedTimestamp } from '../utils/runTiming'
import type { AgentUsage, DashboardWindow, ModelCostByDayEntry, ModelStats, ModelUsageStat } from '../types/run'

interface ExtractedStats {
  turns: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

function extractAgentStats(entry: AgentUsage): ExtractedStats {
  const raw = entry as unknown as Record<string, unknown>
  const nested = (raw['usage'] ?? raw['session_usage']) as Record<string, unknown> | undefined
  if (nested !== undefined && typeof nested['cost'] === 'number') {
    return {
      turns: typeof nested['turns'] === 'number' ? nested['turns'] : (entry.turns ?? 0),
      input: typeof nested['input'] === 'number' ? nested['input'] : 0,
      output: typeof nested['output'] === 'number' ? nested['output'] : 0,
      cacheRead: typeof nested['cacheRead'] === 'number' ? nested['cacheRead'] : 0,
      cacheWrite: typeof nested['cacheWrite'] === 'number' ? nested['cacheWrite'] : 0,
      cost: nested['cost'],
    }
  }
  return {
    turns: entry.turns ?? 0,
    input: entry.input ?? 0,
    output: entry.output ?? 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: entry.cost ?? 0,
  }
}

interface ModelBucket {
  model: string
  rawModel: string
  runIds: Set<string>
  turns: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  cost: number
}

export function getModelStats(window: DashboardWindow = 14): ModelStats {
  const now = new Date()
  const nowMs = now.getTime()
  const validRecords = collectRunRecords()
    .filter((record) => record.manifest.charter === record.charter && record.manifest.run_id === record.runId)
    .map((record) => ({ record, timestamp: getValidStartedTimestamp(record.manifest.started, nowMs) }))
    .filter((entry): entry is { record: CollectedRun; timestamp: number } => entry.timestamp !== null)
  const oldestStartedAtMs = validRecords.reduce<number | undefined>(
    (oldest, entry) => oldest === undefined ? entry.timestamp : Math.min(oldest, entry.timestamp),
    undefined,
  )
  const { start, end } = getDashboardWindowBounds(window, now, oldestStartedAtMs)
  const dates = buildDashboardDateBuckets(window, now, oldestStartedAtMs)
  const dayMap = new Map<string, Map<string, number>>()
  for (const date of dates) dayMap.set(date, new Map())
  const firstDate = dates[0]
  const buckets = new Map<string, ModelBucket>()
  const accumulateToBucket = (model: string, runId: string, stats: ExtractedStats): void => {
    let bucket = buckets.get(model)
    if (!bucket) {
      bucket = { model, rawModel: model, runIds: new Set(), turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0 }
      buckets.set(model, bucket)
    }
    bucket.runIds.add(runId)
    bucket.turns += stats.turns
    bucket.inputTokens += stats.input
    bucket.outputTokens += stats.output
    bucket.cacheReadTokens += stats.cacheRead
    bucket.cacheWriteTokens += stats.cacheWrite
    bucket.cost += stats.cost
  }
  const accumulateToDayMap = (date: string, model: string, cost: number): void => {
    const day = dayMap.get(date)
    if (day) day.set(model, (day.get(model) ?? 0) + cost)
  }
  for (const entry of validRecords) {
    const { record, timestamp } = entry
    if (window !== 'all' && (timestamp < start.getTime() || timestamp >= end.getTime())) continue
    const actualDate = new Date(timestamp).toISOString().slice(0, 10)
    const date = window === 'all' && firstDate !== undefined && actualDate < firstDate ? firstDate : actualDate
    const manifest = record.manifest
    if (manifest.kind === 'team') {
      for (const usage of manifest.usage?.per_agent ?? []) {
        if (!usage.model) continue
        const model = normalizeModelName(usage.model)
        const stats = extractAgentStats(usage)
        accumulateToBucket(model, manifest.run_id, stats)
        accumulateToDayMap(date, model, stats.cost)
      }
    } else {
      for (const step of manifest.steps) {
        if (!step.model || step.cost === null || step.cost === undefined) continue
        const model = normalizeModelName(step.model)
        const stats: ExtractedStats = { turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: step.cost }
        accumulateToBucket(model, manifest.run_id, stats)
        accumulateToDayMap(date, model, step.cost)
      }
    }
  }
  const models: ModelUsageStat[] = [...buckets.values()]
    .map((bucket) => ({
      model: bucket.model, rawModel: bucket.rawModel, runs: bucket.runIds.size,
      turns: bucket.turns, inputTokens: bucket.inputTokens, outputTokens: bucket.outputTokens,
      cacheReadTokens: bucket.cacheReadTokens, cacheWriteTokens: bucket.cacheWriteTokens,
      totalTokens: bucket.inputTokens + bucket.outputTokens + bucket.cacheReadTokens + bucket.cacheWriteTokens,
      cost: bucket.cost,
    }))
    .sort((a, b) => b.cost - a.cost)
  const costByDay: ModelCostByDayEntry[] = dates.map((date) => ({
    date,
    costs: [...(dayMap.get(date) ?? new Map())]
      .map(([model, cost]) => ({ model, cost }))
      .filter((entry) => entry.cost !== 0),
  }))
  return { models, costByDay }
}
