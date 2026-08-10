import type { TaskSubtask } from '@/lib/types/task'

/** Groups subtasks into retry chains. Returns array of chains (each chain = array of subtasks). */
export function buildRetryChains(subtasks: TaskSubtask[]): TaskSubtask[][] {
  const byId = new Map<string, TaskSubtask>(subtasks.map((s) => [s.id, s]))

  function getRootId(id: string, visited = new Set<string>()): string {
    if (visited.has(id)) return id // cycle guard
    visited.add(id)
    const s = byId.get(id)
    if (!s || !s.retry_of) return id
    return getRootId(s.retry_of, visited)
  }

  const chainMap = new Map<string, TaskSubtask[]>()
  const rootOrder: string[] = []

  for (const s of subtasks) {
    const rootId = getRootId(s.id)
    if (!chainMap.has(rootId)) {
      chainMap.set(rootId, [])
      rootOrder.push(rootId)
    }
    chainMap.get(rootId)!.push(s)
  }

  return rootOrder.map((id) => chainMap.get(id)!)
}

export function logicalStatus(chain: TaskSubtask[]): TaskSubtask['status'] {
  if (chain.some((s) => s.status === 'done')) return 'done'
  if (chain.some((s) => s.status === 'skipped')) return 'skipped'
  if (chain[chain.length - 1]?.status === 'running') return 'running'
  if (chain.every((s) => s.status === 'failed')) return 'failed'
  return 'pending'
}

export interface TaskProgressResult {
  done: number
  total: number
  runningStep?: { step: string; startedAt: string }
}

export function computeTaskProgress(subtasks: TaskSubtask[]): TaskProgressResult {
  const chains = buildRetryChains(subtasks)
  const total = chains.length
  const done = chains.filter((c) => logicalStatus(c) === 'done').length

  let runningStep: { step: string; startedAt: string } | undefined
  for (const chain of chains) {
    if (logicalStatus(chain) === 'running') {
      const active = [...chain].reverse().find((s) => s.status === 'running')
      if (active && active.started_at) {
        runningStep = { step: active.step, startedAt: active.started_at }
      }
      break
    }
  }

  return { done, total, runningStep }
}
