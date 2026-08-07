export function getValidStartedTimestamp(value: unknown, nowMs: number): number | null {
  if (!isValidTimestamp(value)) return null
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) && Number.isFinite(nowMs) && timestamp < nowMs ? timestamp : null
}

export interface ActualRunTiming {
  completedAt: Date | null
  durationMs: number | null
}

/** Return true only for a parseable ISO-8601 timestamp with an explicit timezone. */
export function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false
  const dateParts = value.slice(0, 10).split('-').map(Number)
  const timeParts = value.slice(11, 19).split(':').map(Number)
  const year = dateParts[0]
  const month = dateParts[1]
  const day = dateParts[2]
  if (timeParts[0] > 23 || timeParts[1] > 59 || timeParts[2] > 59) return false
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime())
}

/** Validate completion independently, and calculate duration only when both dates are valid. */
export function resolveActualRunTiming(started: unknown, completed: unknown): ActualRunTiming {
  const completedAt = isValidTimestamp(completed) ? new Date(completed) : null
  if (!completedAt) return { completedAt: null, durationMs: null }
  if (!isValidTimestamp(started)) return { completedAt, durationMs: null }
  const durationMs = completedAt.getTime() - new Date(started).getTime()
  return Number.isFinite(durationMs) && durationMs >= 0
    ? { completedAt, durationMs }
    : { completedAt: null, durationMs: null }
}
