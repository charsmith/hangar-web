import 'server-only'
import fs from 'fs'
import path from 'path'
import { parseISO, isValid } from 'date-fns'
import { resolveRunDir } from './pathSafety'
import { normalizeModelName } from '../utils/normalizeModel'
import { getTeamsDir, readRunManifest } from './runs'
import type { AgentUsage, ModelCostByDayEntry, ModelStats, ModelUsageStat } from '../types/run'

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
      turns:      typeof nested['turns']      === 'number' ? (nested['turns'] as number)      : (entry.turns ?? 0),
      input:      typeof nested['input']      === 'number' ? (nested['input'] as number)      : 0,
      output:     typeof nested['output']     === 'number' ? (nested['output'] as number)     : 0,
      cacheRead:  typeof nested['cacheRead']  === 'number' ? (nested['cacheRead'] as number)  : 0,
      cacheWrite: typeof nested['cacheWrite'] === 'number' ? (nested['cacheWrite'] as number) : 0,
      cost:       nested['cost'] as number,
    }
  }

  // Legacy flat fields
  return {
    turns:      entry.turns  ?? 0,
    input:      entry.input  ?? 0,
    output:     entry.output ?? 0,
    cacheRead:  0,
    cacheWrite: 0,
    cost:       entry.cost   ?? 0,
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

export function getModelStats(): ModelStats {
  const teamsDir = getTeamsDir()
  const now = new Date()
  const utcMidnight = (date: Date): Date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const utcDate = (date: Date): string => date.toISOString().slice(0, 10)
  const cutoff30 = new Date(utcMidnight(now).getTime() - 30 * 86400000)
  const cutoff14 = new Date(utcMidnight(now).getTime() - 13 * 86400000)

  // Initialize 14-entry dayMap: date → model → accumulated cost
  const dayMap = new Map<string, Map<string, number>>()
  for (let i = 13; i >= 0; i--) {
    const date = utcDate(new Date(utcMidnight(now).getTime() - i * 86400000))
    dayMap.set(date, new Map())
  }

  const buckets = new Map<string, ModelBucket>()

  function accumulateToBucket(model: string, runId: string, stats: ExtractedStats): void {
    let bucket = buckets.get(model)
    if (!bucket) {
      bucket = {
        model,
        rawModel: model,
        runIds: new Set(),
        turns: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        cost: 0,
      }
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

  function accumulateToDayMap(date: string, model: string, cost: number): void {
    const dayEntry = dayMap.get(date)
    if (!dayEntry) return
    dayEntry.set(model, (dayEntry.get(model) ?? 0) + cost)
  }

  // Walk filesystem
  let charterNames: string[]
  try {
    charterNames = fs.readdirSync(teamsDir)
  } catch {
    charterNames = []
  }

  for (const charterName of charterNames) {
    const charterDir = path.join(teamsDir, charterName)
    let runNames: string[]
    try {
      if (!fs.statSync(charterDir).isDirectory()) continue
      runNames = fs.readdirSync(charterDir)
    } catch {
      continue
    }

    for (const runName of runNames) {
      let runDir: string
      try { runDir = resolveRunDir(teamsDir, charterName, runName) } catch { continue }
      const manifest = readRunManifest(runDir)
      if (!manifest || manifest.charter !== charterName || manifest.run_id !== runName) continue

      const startDate = parseISO(manifest.started)
      if (!isValid(startDate)) continue

      const inWindow30 = startDate >= cutoff30
      const inWindow14 = startDate >= cutoff14
      const dateStr = utcDate(startDate)

      if (manifest.kind === 'team') {
        for (const entry of manifest.usage?.per_agent ?? []) {
          if (!entry.model) continue
          const model = normalizeModelName(entry.model)
          const stats = extractAgentStats(entry)

          if (inWindow30) {
            accumulateToBucket(model, manifest.run_id, stats)
          }
          if (inWindow14) {
            accumulateToDayMap(dateStr, model, stats.cost)
          }
        }
      } else if (manifest.kind === 'chain') {
        for (const step of manifest.steps) {
          if (!step.model || step.cost === null || step.cost === undefined) continue
          const model = normalizeModelName(step.model)

          if (inWindow30) {
            accumulateToBucket(model, manifest.run_id, {
              turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: step.cost,
            })
          }
          if (inWindow14) {
            accumulateToDayMap(dateStr, model, step.cost)
          }
        }
      }
    }
  }

  // Assemble models[]
  const models: ModelUsageStat[] = [...buckets.values()]
    .map((b) => ({
      model: b.model,
      rawModel: b.rawModel,
      runs: b.runIds.size,
      turns: b.turns,
      inputTokens: b.inputTokens,
      outputTokens: b.outputTokens,
      cacheReadTokens: b.cacheReadTokens,
      cacheWriteTokens: b.cacheWriteTokens,
      totalTokens: b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens,
      cost: b.cost,
    }))
    .sort((a, b) => b.cost - a.cost)

  // Assemble costByDay[]
  const costByDay: ModelCostByDayEntry[] = [...dayMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, modelMap]) => ({
      date,
      costs: [...modelMap.entries()]
        .filter(([, cost]) => cost > 0)
        .map(([model, cost]) => ({ model, cost })),
    }))

  return { models, costByDay }
}
