# Job duration (proposed future harness contract)

This document describes a **proposed future** timing contract. The current dashboard does
not parse a harness timing field and does not claim authoritative processing time. Current
historical values use manifest wall boundaries, completed task-ledger intervals, and (as a
last resort) member usage elapsed values. Task-ledger and member usage are heuristics and
may include waiting, delegated work, or overlapping activity.

## Proposed schema

```ts
interface ProposedHarnessTiming {
  schemaVersion: 1
  wallStartedAt: string
  wallCompletedAt: string | null
  processingIntervals: Array<{
    startedAt: string
    completedAt: string
    agent?: string
    reason?: 'model' | 'tool' | 'coordination'
  }>
  suspendIntervals?: Array<{
    startedAt: string
    completedAt: string
    reason: 'suspended' | 'sleep' | 'waiting' | 'no-progress'
  }>
}
```

All timestamps are RFC3339 instants with an explicit offset or `Z`; starts must be less
than or equal to ends. Intervals use the half-open `[start,end)` convention. Unknown
fields are ignored. An unknown schema is non-authoritative and must not be consumed as
current timing data.

## Precedence and conflicts

When implemented, auditable harness processing intervals will outrank task-ledger and
member usage estimates. Manifest wall boundaries remain the boundary unless a future
version explicitly replaces them. Intervals are clipped to wall boundaries. If explicit
totals disagree with auditable intervals, the intervals win and a conflict diagnostic is
surfaced. Unmatched suspend/resume records are incomplete and non-exact. Suspension is
idle but remains included in wall time. A monotonic field or sequence should identify
clock changes.

Historical fallback remains filesystem heuristics: task-ledger before member usage, with
an unavailable value when neither supplies evidence. No current parser or `harness`
source is implemented by this document.
