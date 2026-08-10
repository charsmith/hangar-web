import type { TaskSubtask } from '@/lib/types/task'

/** A deterministic connected component of retry attempts. */
export interface LogicalTask {
  key: string
  attempts: TaskSubtask[]
  representative: TaskSubtask
  status: TaskSubtask['status']
}

function timestamp(subtask: TaskSubtask): number {
  const started = subtask.started_at ? Date.parse(subtask.started_at) : Number.NaN
  if (Number.isFinite(started)) return started
  const completed = subtask.completed_at ? Date.parse(subtask.completed_at) : Number.NaN
  return Number.isFinite(completed) ? completed : Number.NEGATIVE_INFINITY
}

function attemptOrder(a: TaskSubtask, b: TaskSubtask, indexes: Map<TaskSubtask, number>): number {
  const at = timestamp(a)
  const bt = timestamp(b)
  if (at !== bt) return at - bt
  const ac = a.completed_at ? Date.parse(a.completed_at) : Number.NaN
  const bc = b.completed_at ? Date.parse(b.completed_at) : Number.NaN
  if (Number.isFinite(ac) && Number.isFinite(bc) && ac !== bc) return ac - bc
  const ai = indexes.get(a) ?? 0
  const bi = indexes.get(b) ?? 0
  if (ai !== bi) return ai - bi
  return a.id.localeCompare(b.id)
}

/** Build retry components using an undirected relation; malformed links are orphans. */
export function buildLogicalTasks(subtasks: TaskSubtask[]): LogicalTask[] {
  const parent = subtasks.map((_, index) => index)
  const find = (index: number): number => {
    let root = index
    while (parent[root] !== root) root = parent[root]
    while (parent[index] !== index) {
      const next = parent[index]
      parent[index] = root
      index = next
    }
    return root
  }
  const byId = new Map<string, number>()
  subtasks.forEach((subtask, index) => { if (!byId.has(subtask.id)) byId.set(subtask.id, index) })
  const union = (left: number, right: number): void => {
    const a = find(left); const b = find(right)
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
  }
  subtasks.forEach((subtask, index) => {
    const target = typeof subtask.retry_of === 'string' ? byId.get(subtask.retry_of) : undefined
    if (target !== undefined) union(index, target)
  })
  const groups = new Map<number, TaskSubtask[]>()
  subtasks.forEach((subtask, index) => {
    const root = find(index)
    groups.set(root, [...(groups.get(root) ?? []), subtask])
  })
  const indexes = new Map(subtasks.map((subtask, index) => [subtask, index]))
  return [...groups.entries()]
    .sort((a, b) => (indexes.get(a[1][0]) ?? 0) - (indexes.get(b[1][0]) ?? 0))
    .map(([root, attempts]) => {
      const ordered = [...attempts].sort((a, b) => attemptOrder(a, b, indexes))
      const representative = [...attempts].sort((a, b) => attemptOrder(b, a, indexes))[0] ?? attempts[0]
      const done = attempts.some((attempt) => attempt.status === 'done')
      const running = attempts.filter((attempt) => attempt.status === 'running').sort((a, b) => attemptOrder(b, a, indexes))[0]
      const pending = attempts.filter((attempt) => attempt.status === 'pending').sort((a, b) => attemptOrder(b, a, indexes))[0]
      const skipped = attempts.some((attempt) => attempt.status === 'skipped')
      const status = done ? 'done' : running ? 'running' : pending ? 'pending' : skipped ? 'skipped' : 'failed'
      return { key: String(root), attempts: ordered, representative, status } satisfies LogicalTask
    })
}

/** Groups subtasks into canonical retry components. */
export function buildRetryChains(subtasks: TaskSubtask[]): TaskSubtask[][] {
  return buildLogicalTasks(subtasks).map((task) => task.attempts)
}

export function logicalStatus(chain: TaskSubtask[]): TaskSubtask['status'] {
  return buildLogicalTasks(chain)[0]?.status ?? 'pending'
}

export interface TaskProgressResult {
  done: number
  total: number
  runningStep?: { step: string; startedAt: string }
  subtasks?: TaskSubtask[]
}

export function computeTaskProgress(subtasks: TaskSubtask[]): TaskProgressResult {
  const components = buildLogicalTasks(subtasks)
  const result: TaskProgressResult = {
    done: components.filter((component) => component.status === 'done').length,
    total: components.length,
  }
  const running = components.find((component) => component.status === 'running')
  const active = running?.attempts.find((attempt) => attempt.status === 'running' && attempt.started_at)
  if (active?.started_at) result.runningStep = { step: active.step, startedAt: active.started_at }
  return result
}
