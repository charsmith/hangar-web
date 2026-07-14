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

export function computeTaskProgress(subtasks: TaskSubtask[]): { done: number; total: number } {
  const chains = buildRetryChains(subtasks)
  const total = chains.length
  const done = chains.filter((c) => logicalStatus(c) === 'done').length
  return { done, total }
}
