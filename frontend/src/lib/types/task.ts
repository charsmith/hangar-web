export type TaskSubtaskStatus = 'pending' | 'running' | 'done' | 'failed'

export interface TaskSubtask {
  id: string
  step: string
  assignee: string
  status: TaskSubtaskStatus
  msg_id?: string
  started_at?: string
  completed_at?: string
}

export interface TaskLedger {
  task: string
  subtasks: TaskSubtask[]
}

export interface StepTimingSample {
  durationMs: number
  runId: string
  completedAt: string
}

export interface StepStatEntry {
  samples: StepTimingSample[]
  medianMs: number
  p75Ms: number
  slowThresholdMs: number // 2× medianMs
}

export type StepStats = Record<string, StepStatEntry>
