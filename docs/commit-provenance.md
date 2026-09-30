# Commit provenance

The run detail Commits tab presents bounded commit metadata and, where available, changed-file detail. Dashboard support for saved snapshots **does not provide end-to-end durability**: the separate harness producer follow-up below remains outstanding, so the dashboard cannot guarantee that new or existing runs contain saved patches.

## Source selection and authorization

A live run may enumerate commits only from its trusted live `worktreePath`, and only when the manifest `base` is an exact 40- or 64-character hexadecimal commit hash. It uses the fixed Git range `base..HEAD` after `--end-of-options`; neither `repoDir` nor a target repository is used to enumerate run history. Enumeration is capped at 5,000 commits per worktree. When the cap is reached, the total and page count describe only the enumerated commits and the UI says: “Showing the first 5,000 commits in this worktree; the full history was not enumerated.”

Completed runs use the manifest commit set as canonical. When a worktree is missing, its base is invalid, or its path is untrusted, the dashboard uses manifest commits and does not substitute arbitrary repository history. String hashes in `merge_evidence.deliveredCommits` are joined to commit records for merged provenance; legacy object-form `deliveredCommits` remains supported. List APIs bound output to 100 worktrees, 25 commit records per worktree summary, and 100 page items. Subjects are limited to 512 characters and displayed paths to 1,024 characters. Truncation/degradation is explicit. For compatibility with older manifest formats that have no run-level status and no exact-hash base, bounded legacy Git inspection (`git log -n 100`) remains available only for a trusted manifest worktree/legacy path; a manifest with an explicit run status never takes this fallback.

Commit detail first requires exact membership of the requested full SHA in the selected worktree's full manifest commit set. This is independent of paginated list summaries. After authorization, live detail candidates are tried in this order: the selected entry's trusted `worktreePath`; its trusted `repoDir`; then the first target entry's trusted `repoDir`. For legacy entries where `worktreePath` is absent, the selected entry's trusted legacy `path` is considered before its `repoDir`. Every candidate is canonicalized and checked against `HANGAR_TRUSTED_REPO_ROOTS`; untrusted, missing, or non-directory paths are not passed to Git. An explicitly present malformed/non-absolute `worktreePath` disables candidate fallback. These detail fallbacks inspect the already-authorized exact SHA only; they do not enumerate history or authorize commits from another manifest entry. If live inspection candidates fail, the dashboard may read an authorized V1 snapshot; otherwise legacy metadata remains metadata-only and the UI reports that the diff is unavailable. Missing patch data is never treated as an empty diff. Uncommitted changes are grouped display-only metadata and have no diff endpoint.

## V1 saved snapshot contract

Snapshots, when produced by the harness, use the SHA-only path:

```text
session/commit-details/v1/{lowercase-full-sha}.json
```

The dashboard derives this path from a validated full SHA and constants, and reads it only after exact selected-manifest-worktree membership succeeds. It does not accept an artifact path from a request or manifest. Reads reject symlinked path components and non-regular files, enforce a 10 MiB artifact byte cap before JSON parsing, use `O_NOFOLLOW` where available, and verify real-path containment under the run directory. Unsupported schemas, malformed JSON, invalid summaries, invalid states, and mismatched hashes fail safely.

The V1 artifact has `schemaVersion: 1`, the matching full `hash`, `capturedAt`, commit `header`, a `summary`, `files`, and `diffState` (`complete` or `partial`). Each file includes path/status, additions/deletions, binary metadata, and `patchState`:

- `complete`: a required text patch beginning with `diff --git`.
- `truncated`: a retained prefix that begins with `diff --git`.
- `omitted`: file metadata is retained but no patch property is present.
- `binary`: binary file metadata and no text patch.
- `empty`: no content changes and **no `patch` property at all**, including no header-only diff segment. Mode-only changes, empty-file additions, and pure renames without hunks use this state. The UI says “No content changes”.

A present text patch is limited to 256 KiB measured in UTF-8 bytes. At most 500 file records are accepted; snapshots with more are rejected. `filesOmitted` equals the number of listed files with `patchState: omitted`. `filesNotListed` equals `filesChanged - files.length`. With no unlisted files, addition/deletion/binary/rename totals equal the listed sums; when files are unlisted, the totals must be at least the listed sums. `diffState` is `complete` exactly when every listed state is complete, empty, or binary and no files are unlisted; truncated/omitted patches or unlisted files require `partial`.

These are consumer validation/resource limits. They do not assert that an artifact producer exists or that saved detail is already durable.

## Required harness producer follow-up — out of scope

The next authorized change is in the harness repository, specifically `src/workspace/worktree.ts` and `extensions/lib/tmux-subagent-lifecycle.ts`. It has not been implemented or tested by this dashboard-only change.

In `teardownCharterWorktree`, capture snapshots **after commit listing and before any `removeWorktree` or branch deletion**. Capture must also run on paths that retain a worktree/branch for recovery, so teardown outcome does not decide whether detail survives. Include **target-entry commits as well as shared/member worktree commits**: target entries currently have an early-return/no-worktree path, so route their listed commits through the same snapshot-capture helper before that return without attempting worktree removal. Lifecycle target-repository commit listings must call that helper while target repository commits are still available.

Write artifacts atomically using a temporary file in the same directory followed by rename. Keep manifest commit records/evidence as the complete commit-set source; snapshots supplement them. Enforce **256 KiB per file patch**, **10 MiB aggregate snapshot artifact bytes per run**, and **500 file records per commit**. Reserve up to **2 MiB** of the aggregate budget for snapshot metadata and use at most **8 MiB** for patch payloads. Oversized individual patches are stored as valid `diff --git`-prefixed truncated prefixes. Once aggregate patch budget is exhausted, omit subsequent patches and mark them `omitted`. For more than 500 changed files, include at most 500 records, set `filesNotListed` accurately, and mark the snapshot partial. If metadata cannot fit in the aggregate budget, omit the snapshot and record a bounded capture status in the manifest; never drop the commit hash. Capture failures must not prevent normal teardown or run reporting.

Follow-up acceptance tests should cover: capture order (after listing, before removal/deletion); capture on retained-worktree/branch outcomes; target-entry helper invocation before its early return without removal; target lifecycle listings; atomic temporary-file/rename behavior and interruption safety; per-patch truncation; aggregate patch-budget omissions; the 500-file cap and `filesNotListed`; the total 10 MiB limit and 2 MiB metadata/8 MiB patch split; metadata-budget omission and manifest capture status; and proof that capture failures do not block teardown, completion bookkeeping, or reporting.
