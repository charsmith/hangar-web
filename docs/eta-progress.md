# ETA and active-processing progress

ETA is a heuristic, expressed in **milliseconds internally** and displayed as active time (for example, `~3m active remaining`). Run duration remains wall-clock time; idle/sleep correction affects ETA and interpolation only, never the duration displayed for a run.

## Composition and baselines

The current task ledger is reduced to canonical retry components. A failed attempt and its successful retry count once; cycles and orphan retry links are deterministic and safe. A current task uses a normalized step median first, then an assignee/role median. Unknown tasks add no fabricated milliseconds. A run median is used only when every current task baseline is unknown, not mixed into a partially known composition.

Completed representatives provide pace evidence. With no completed evidence, known pending/running composition uses pace `1`. Valid completed decomposition may scale a wall interval by its active-processing ratio; malformed or incomplete decomposition falls back to wall time. Task-ledger provenance outranks member-usage provenance, which outranks wall-clock fallback. Zero active processing is valid evidence but does not imply future work takes zero time.

## Concurrency and interpolation

Completed and running intervals use half-open `[start, end)` ranges. End events are processed before starts at equal timestamps, so touching tasks do not overlap. ETA divides known concurrent work by measured peak concurrency while respecting the longest running residual. Unknown tasks do not create work or concurrency. Within-step progress uses the same active ratio when available and caps at 99% of a step.

## Lifecycle and missing data

Live ETA and interpolation are enabled only for `starting` and `running` runs with a valid start and no valid completion. Suspended and terminal statuses retain static progress and wall duration. Missing ledgers, malformed timestamps, unknown schema versions, incomplete decompositions, and missing historical baselines degrade safely to static progress or an explicitly unavailable estimate.

See [`job-duration.md`](./job-duration.md) for the authoritative wall-clock, processing, idle, quality, and provenance schema. ETA is a heuristic projection; duration fields and their precedence remain authoritative and independent of ETA.
