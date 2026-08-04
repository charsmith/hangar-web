# Project grouping

Hangar derives a run's project from explicit target metadata only. It checks worktrees in target, shared, then other-worktree order, and finally `session/launch.json.target_dir`. Values are trimmed, Windows separators are normalized, and the POSIX basename becomes the project label. `workDir`, charter names, and run IDs are never used.

Runs without a valid project are **Unassigned**. The literal basename `null` is a normal named project; the API uses `project=__none__` to filter Unassigned. The Projects page aggregates runs from the same cached run snapshot used by the runs list and provides links back to exact run filters.

The runs page supports exact free-form project filtering, an Unassigned control, charter/status/search filters, and pagination. Collection endpoints are non-polling because project summaries are filesystem snapshots rather than live run state.
