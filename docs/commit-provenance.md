# Commit provenance

The run detail Commits tab reports persisted and live Git evidence for each recorded worktree.

`deliveredCommits` entries are labelled **merged**; legacy `commits` entries are labelled
**branch**. When a trusted worktree is available, the dashboard refreshes this evidence from
Git using `git log` and `git status --porcelain=v1`. A successful empty response is authoritative
and is shown as **empty**, rather than falling back to stale persisted commits. If Git is
unavailable, persisted evidence is shown; a worktree without evidence is **unavailable**.

For safety, live inspection only runs for directories beneath a real path listed in
`HANGAR_TRUSTED_REPO_ROOTS`. The value is a colon-separated absolute path list on Linux/macOS
(and should be passed through Docker Compose when repositories are mounted into the container).
Git is invoked with `execFile`, no shell, a 1.5 second timeout, and a 256 KiB output limit.
