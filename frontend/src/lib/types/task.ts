export type TaskSubtaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface TaskSubtask {
  id: string
  step: string
  assignee: string
  status: TaskSubtaskStatus
  msg_id?: string
  started_at?: string
  completed_at?: string
  retry_of?: string   // id of the failed predecessor entry; absent on first attempts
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

export interface CharterStats {
  stepStats: StepStats
  /** Median total run duration in ms across completed runs for this charter. null when fewer than 2 completed runs. */
  runMedianMs: number | null
}
