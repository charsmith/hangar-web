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
  /** Optional wall-clock duration recorded by the producer. */
  wallDurationMs?: number
  /** Optional active-processing duration recorded by the producer. */
  activeDurationMs?: number
  /** Provenance for active duration data. */
  durationSource?: 'task-ledger' | 'member-usage' | 'wall-clock'
}

export interface TaskLedger {
  task: string
  subtasks: TaskSubtask[]
}

export interface StepTimingSample {
  /** Active-scaled duration when a complete decomposition exists, otherwise wall time. */
  durationMs: number
  runId: string
  completedAt: string
  wallDurationMs?: number
  activeDurationMs?: number
  durationSource?: 'task-ledger' | 'member-usage' | 'wall-clock'
}

export interface StepStatEntry {
  samples: StepTimingSample[]
  medianMs: number
  p75Ms: number
  slowThresholdMs: number // 2× medianMs
}

export type StepStats = Record<string, StepStatEntry>

// NEW — per-assignee aggregate data for ETA fallback
export interface AssigneeStatEntry {
  /** All timing samples across all steps for this assignee. */
  samples: StepTimingSample[]
  /** Median duration across all samples for this assignee. */
  medianMs: number
}

/** Record keyed by assignee name (e.g. "planner", "implementer"). */
export type AssigneeStats = Record<string, AssigneeStatEntry>

export interface CharterStats {
  stepStats: StepStats
  /** Per-assignee median durations — used as fallback when step label is novel.
   *  Known limitation: samples list grows unbounded for high-volume charters. */
  assigneeStats: AssigneeStats    // NEW
  /** Median total run duration in ms across completed runs for this charter. null when fewer than 2 completed runs. */
  runMedianMs: number | null
}
