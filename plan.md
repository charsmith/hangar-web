# Plan: Revisit the run detail Commits tab

## Goal and scope

This is a **pure Next.js dashboard**, not a Next.js/Python application. It reads run artifacts from the filesystem through server-side data access and API routes. The frontend uses strict TypeScript, React, SWR, Vitest, and Yarn. No dependency addition is planned.

This run is **dashboard-only**. The separate harness repository at `/Users/charsmith/code/hacking/hangar` is readable but outside the assigned worktree and out of scope. The dashboard can support a documented durable-artifact contract, but must not claim end-to-end durability until the separately authorized harness follow-up produces the artifacts.

The current Commits implementation already has list/detail APIs, Git inspection helpers, and a file/diff detail viewer. The durability gap is that completed run manifests retain commit hashes and subjects but not file patches; after worktree cleanup, the dashboard cannot reconstruct diffs.

## Existing behavior and harness findings

- `frontend/src/lib/data/commits.ts` prefers `session/manifest.json`, with a legacy root-manifest fallback, and normalizes manifest commit entries. Live inspection currently uses `git log -n 100`, which can include unrelated history and omit run commits beyond that cap.
- `frontend/src/lib/data/commitDetails.ts` inspects Git for selected commits; if the worktree or Git is unavailable, it can return persisted commit metadata but not file diffs.
- `frontend/src/lib/data/gitInspection.ts` uses shell-free `execFile` with time/output limits.
- `CommitsViewer.tsx` lists commits and uncommitted paths. `CommitDetailViewer.tsx` already renders per-file metadata and line diffs using expandable disclosures.
- In the separate harness, team runs use `{run}/session/manifest.json`; `input.md` and `output.md` are at the run root. Launch populates `manifest.worktrees` in `extensions/lib/tmux-subagent-team-spawn.ts`.
- At completion, `extensions/lib/tmux-subagent-lifecycle.ts` calls `teardownCharterWorktree`, writes commit metadata and delivery evidence to the manifest, then marks the run complete. `src/workspace/worktree.ts` defines commits as `{ hash, subject }`; `merge_evidence.deliveredCommits` is a **string array of hashes**. The teardown can remove worktrees and branches, so this data is insufficient to reconstruct finished diffs.
- Relevant harness tests are `src/workspace/worktree.test.ts` and `extensions/lib/tmux-subagent-lifecycle.test.ts`. They are not part of this dashboard change.

## Durable artifact contract

Use a SHA-only snapshot key so artifacts do not depend on a worktree array index, which may drift:

```text
session/commit-details/v1/{lowercase-full-sha}.json
```

Before reading a snapshot, the dashboard must verify that the requested full SHA is present in the **selected manifest worktree**. The SHA-only artifact key does not replace that authorization check.

```ts
type FilePatchState = 'complete' | 'truncated' | 'omitted' | 'binary' | 'empty'
type CommitDiffState = 'complete' | 'partial'

interface PersistedCommitSnapshotV1 {
  schemaVersion: 1
  hash: string
  capturedAt: string
  header: {
    subject: string
    message: string
    authorName: string | null
    authorEmail: string | null
    authoredAt: string | null
    committerName: string | null
    committerEmail: string | null
    committedAt: string | null
  }
  summary: {
    filesChanged: number
    additions: number
    deletions: number
    binaryFiles: number
    renamedFiles: number
    filesOmitted: number
    filesNotListed: number
  }
  files: Array<{
    path: string
    oldPath?: string
    status: string
    additions: number
    deletions: number
    binary: boolean
    patchState: FilePatchState
    patch?: string
  }>
  diffState: CommitDiffState
}
```

`patch`, when present, is the per-file `git show --format= --patch` segment beginning with `diff --git`. A truncated patch is a truncated prefix and must still begin with that header. `complete` requires a patch; `truncated` requires a present partial patch; `omitted` means no patch was retained; `binary` means no text patch; and `empty` means the valid diff segment is empty.

`summary.filesOmitted` counts listed file records whose `patchState` is `omitted`. `summary.filesNotListed` counts files omitted from the file list because of the file-count cap. Validate `filesChanged === files.length + filesNotListed`. `diffState` is `complete` exactly when every listed file state is `complete`, `empty`, or `binary` **and** `filesNotListed === 0`; it is `partial` if any file is `truncated` or `omitted`, or if any files are not listed. An empty file list with no files omitted/not listed is complete. Reject snapshots whose hash does not exactly match the requested SHA or whose summary and patch-state fields are inconsistent.

### Required harness follow-up, explicitly out of scope

Document this exact follow-up in `docs/commit-provenance.md`; do not implement it in this run:

- Files: harness `src/workspace/worktree.ts` and `extensions/lib/tmux-subagent-lifecycle.ts`.
- In `teardownCharterWorktree`, capture snapshots **after commit listing and before any `removeWorktree` or branch deletion**. Capture must happen on success and on paths that retain a branch/worktree for recovery, so a teardown outcome does not determine whether commit detail survives.
- Include **target-entry commits as well as shared/member worktree commits**. Target entries currently have an early-return/no-worktree path; route their listed commits through the same snapshot-capture helper before that return, without attempting worktree removal. Lifecycle target commit listings must invoke that helper while the target repository and commits are still available.
- Store artifacts at `session/commit-details/v1/{sha}.json` in the run artifact directory. Keep manifest commit records/evidence as the complete commit-set source; snapshots supplement them.
- Write snapshots atomically with a temporary file in the same directory followed by rename.
- Enforce these concrete limits: **256 KiB per file patch**, **10 MiB aggregate snapshot artifact bytes per run**, and **500 file records per commit**. Reserve up to **2 MiB** of the aggregate budget for snapshot metadata and use at most **8 MiB** for patch payloads. A patch over its per-file cap is stored as a valid `diff --git`-prefixed prefix with `patchState: 'truncated'`; if the aggregate patch budget is exhausted, omit subsequent patches and mark them `omitted`. If a commit has more than 500 changed files, include at most 500 file records, set `filesNotListed` to the remaining count, and mark the commit partial. If metadata cannot be written within the reserved/remaining aggregate budget, omit that snapshot and record a bounded snapshot-capture status in the manifest; never drop the commit hash from the manifest. Capture failures must not prevent normal teardown/reporting.
- Harness tests for these behaviors are follow-up acceptance tests listed below. They are not run or claimed as completed in this dashboard-only task.

The final report must state that the harness follow-up remains outstanding and must not claim end-to-end durable diffs.

## Files to create or modify

### Dashboard repository

1. **Modify `frontend/src/lib/types/commits.ts`**
   - Add explicit V1 snapshot, file patch-state, and commit diff-state types.
   - Include `summary.filesOmitted` and `summary.filesNotListed`; extend detail types to distinguish live detail, saved V1 detail, legacy metadata-only detail, and unavailable/missing detail.
   - Add run/worktree degradation or truncation fields to `RunCommits`.
   - Keep legacy-compatible fields and avoid `any`.

2. **Modify `frontend/src/lib/data/commits.ts`**
   - For a **live, trusted `worktreePath` only**, and only when `base` passes `exactHash`, enumerate run commits using `base..HEAD`; use fixed Git argv and place the validated range after `--end-of-options`.
   - Never enumerate `base..HEAD` against `repoDir` or a target-repo path. Do not use either as fallback for run commit enumeration.
   - Use manifest commits as the canonical source for finished runs. If base is missing/invalid or a worktree is removed/untrusted, use manifest commits rather than arbitrary repository history.
   - Normalize harness `merge_evidence.deliveredCommits: string[]` by matching hashes to `commits[]` records and marking matched records merged. Preserve compatibility with legacy object-form `deliveredCommits`.
   - Hard-cap live enumeration at **5,000 commits per worktree**. Reaching the cap sets `degraded: true` and an overall truncated/degraded result.
   - Bound response contents independently of page: at most **100 worktree entries**, **25 commit records per worktree** in returned worktree summaries, and **100 commit items per page**. Trim subjects to 512 characters and displayed paths to 1,024 characters. If records are dropped, mark truncation/degradation. Normalize only known, bounded evidence fields instead of copying arbitrary manifest objects.
   - Preserve the paginated response contract: `items`, `total`, `page`, and `page_size`.

3. **Modify `frontend/src/lib/data/commitDetails.ts`**
   - Require the exact requested hash in the selected manifest worktree before Git inspection or snapshot reads.
   - Prefer live Git detail for an available trusted worktree; otherwise read and validate `session/commit-details/v1/{sha}.json`.
   - Require an exact snapshot/request hash match; validate schema, file records, summary counts, `filesOmitted`, `filesNotListed`, patch-state invariants, and commit-level `diffState`.
   - Parse present patches into the existing `DiffLine` representation.
   - Preserve metadata-only behavior for legacy records without snapshots; never represent missing legacy patch data as an empty diff.

4. **Secure snapshot reads in `frontend/src/lib/data/commitDetails.ts` or a focused server-only helper**
   - Derive the path from constants and a validated, lowercased full SHA only; never use an artifact path supplied by a manifest or request.
   - Use `lstat` to reject symlinks and non-regular files in relevant components. Enforce a fixed maximum file-byte size **before JSON parse**.
   - Open with `O_NOFOLLOW` where available, read through the opened descriptor, and verify final real-path containment within the resolved run directory. Use `lstat` and containment checks where `O_NOFOLLOW` is unavailable.
   - Reject traversal, symlink escapes, oversized files, malformed JSON, and unsupported schema versions with safe outcomes.

5. **Modify `frontend/src/lib/data/gitInspection.ts`**
   - Preserve shell-free `execFile`, fixed argv, timeout, and output limits.
   - Permit live range inspection only on trusted live worktree paths and with a validated exact-hash base. Keep `--end-of-options` and `--` argument discipline.
   - Map Git timeout/output-limit failures to sanitized degraded/unavailable outcomes.

6. **Modify `frontend/src/components/runs/CommitsViewer.tsx`**
   - Preserve the existing typed props and selected-commit URL navigation.
   - Pass `isActive` to `useCommitDetail(charter, runId, selected, index, isActive)` so detail requests revalidate only for live runs and stop revalidating after completion.
   - Show an explicit truncated/degraded-list notice when caps apply. Keep live/saved, provenance, and worktree/location labels.
   - Render uncommitted changes as a grouped, non-navigable list by worktree, labelled **“uncommitted — diff not available.”** Do not add an endpoint or link for uncommitted diffs.

7. **Modify `frontend/src/components/runs/CommitDetailViewer.tsx`**
   - Keep the existing typed detail prop and callback API and keyboard-accessible file disclosures.
   - Keep skeleton placeholders, not spinners, while loading.
   - Browse changed files and render per-file additions, deletions, rename/binary status, and line diffs.
   - Label live versus saved data, and clearly distinguish truncated, omitted, binary, and empty patches. Never render missing patch content as an empty diff.

8. **Modify API routes**
   - Update `frontend/src/app/api/v0/runs/[charter]/[run_id]/commits/route.ts` to enforce the 100-item page-size bound and safely return truncation/degradation data.
   - Update `frontend/src/app/api/v0/runs/[charter]/[run_id]/commits/[hash]/route.ts` to retain exact hash/worktree validation and safely represent snapshot, legacy metadata-only, and unavailable states.
   - Do not expose raw filesystem paths, Git stderr, or parse errors.

9. **Modify `frontend/src/lib/api.ts`**
   - Keep SWR as the client boundary and preserve active-run polling.
   - Ensure detail refresh is enabled only while the run is active and disabled on completion. Keep types aligned to new list and detail states.
   - Do not add an uncommitted-diff hook.

10. **Modify `docs/commit-provenance.md`**
    - Document the SHA-only V1 contract, hash authorization, per-file patch states, snapshot validation and dashboard limits, live-only trusted `base..HEAD` enumeration, manifest-canonical finished runs, and legacy metadata-only behavior.
    - Document the exact out-of-scope harness follow-up described above: the two harness files; capture inside `teardownCharterWorktree` after commit listing and before removal/deletion; inclusion of target-entry as well as shared/member commits; atomic temp-file-and-rename writes; and the **256 KiB / 10 MiB / 500-file** limits, including the metadata/patch budget split and limit outcomes.
    - State clearly that dashboard support alone does not provide end-to-end durability.

### Server/client boundary and data flow

- Keep manifest reads, Git invocation, snapshot reads/validation, and patch parsing in server-only `frontend/src/lib/data/*`.
- API route handlers return sanitized typed JSON only.
- `frontend/src/lib/api.ts` remains the SWR client boundary.
- `CommitsViewer` and `CommitDetailViewer` remain client components because they use URL search state, browser history, and interactive file selection.
- Flow: run-detail page → active-aware SWR hook → commits route → server-only manifest and live-worktree reader → bounded paginated JSON. Selecting a commit calls the existing detail endpoint → manifest hash authorization → trusted live Git, or V1 snapshot fallback → normalized detail JSON.
- Uncommitted files remain a display-only grouped list; no uncommitted-diff endpoint is added.
- No dependency addition is planned. Use Yarn if package changes become necessary.

## Security and resource constraints

- Validate charter/run components and exact 40- or 64-character hexadecimal commit SHAs.
- Run `base..HEAD` only against a live trusted `worktreePath` with an exact-hash-valid base. Never query `repoDir` or target repos for that range.
- Enforce `HANGAR_TRUSTED_REPO_ROOTS` containment and real-path checks before Git inspection; never pass an untrusted manifest path to Git.
- Derive the artifact path from constants and SHA only; require the hash in the selected manifest worktree; reject symlinks and verify containment within the run directory.
- Use `lstat`, enforce snapshot byte limits before parsing, open with `O_NOFOLLOW` where supported, and verify final real-path containment.
- Bound manifest/artifact bytes, worktree count, live commits per worktree (5,000), returned worktrees (100), per-worktree response records (25), page items (100), displayed field lengths, files, and patches. Report caps explicitly.
- Validate snapshot consistency: matching hash; required patch for `complete`; `diff --git` prefix for complete/truncated patches; no text patch for binary/empty/omitted; `filesChanged === files.length + filesNotListed`; correct `filesOmitted`; summary counts consistent with listed records; and `diffState` derived consistently from patch states plus `filesNotListed`.
- Use fixed, shell-free Git arguments with timeout/output limits. Do not expose stderr, internal paths, rejected raw values, or arbitrary manifest objects.

## TDD breakdown — tests to write before implementation

### Dashboard commit data, source selection, and bounds
- `getRunCommits` enumerates `base..HEAD` only for a live trusted worktree with an exact-hash-valid base.
- The validated base range follows `--end-of-options` and Git is invoked shell-free with bounded timeout/output.
- Missing base falls back to manifest commits without querying Git.
- Invalid base falls back to manifest commits without querying Git.
- A removed worktree with `repoDir` present does not query that repository for run commits.
- A finished run uses manifest commits as canonical, not repository history.
- Live enumeration caps at 5,000 and marks the worktree/run degraded and truncated.
- The UI displays an explicit truncated-list notice for a capped result.
- Each response caps worktrees at 100, per-worktree records at 25, and page items at 100.
- Serialized response size remains bounded on page 1 and a later page; pages do not carry unbounded worktree commit arrays.
- Harness-shaped `merge_evidence.deliveredCommits: string[]` joins to `commits[]` subjects and yields merged provenance.
- Legacy object-form `deliveredCommits` continues to normalize correctly.
- Malformed manifest records are isolated without discarding valid commits.

### Dashboard snapshot format and security
- A valid SHA-keyed V1 snapshot returns changed-file metadata and parsed diffs after worktree removal.
- A snapshot whose hash differs from the requested SHA is rejected.
- A complete file requires a patch beginning with `diff --git`.
- A truncated patch, when present, begins with `diff --git`.
- Omitted, binary, and empty states reject incompatible text patches.
- `filesOmitted` matches the number of listed omitted-patch records.
- `filesNotListed` matches `filesChanged - files.length`.
- Summary counts match normalized listed records and the unlisted-file count.
- Commit `diffState` is complete exactly for complete/empty/binary file states with no unlisted files; it is partial when a patch is truncated/omitted or files are not listed.
- Unsupported schemas, malformed records, invalid hashes, oversized artifacts, excessive file records, oversized patches, and inconsistent summaries fail safely.
- Artifact byte cap is enforced before JSON parsing.
- Snapshot reads use `O_NOFOLLOW` where available and reject symlinked files/directories.
- Final real-path containment rejects artifact paths escaping the run root.
- SHA-only path resolution rejects traversal and malformed selectors.
- A snapshot cannot be read unless its exact SHA exists in the selected manifest worktree.
- Live trusted Git detail is preferred; a valid snapshot is used when Git fails.
- Legacy finished records without snapshots do not claim an empty diff.
- A successful live-empty result does not revive stale persisted data.
- Untrusted worktrees and Git timeout/output failures do not invoke unsafe commands or leak paths/stderr.

### API and UI
- Commits route enforces pagination bounds and returns the bounded response shape.
- Detail route preserves exact hash/worktree validation and safely reports saved, legacy metadata-only, and missing states.
- Commits UI displays active status and truncation/degradation.
- Commit controls navigate to selected commit detail; uncommitted files are non-navigable.
- Uncommitted files are grouped by worktree and labelled “uncommitted — diff not available.”
- Detail UI displays changed-file metadata and complete file diffs.
- Binary, empty, omitted, and truncated states are distinct and correctly described.
- Commit-detail loading renders a skeleton, not a spinner.
- `CommitsViewer` passes the active-run value to `useCommitDetail`.
- Active detail data revalidates while the run is active and stops revalidating when the run completes.
- Loading, error, empty, unavailable, and malformed states remain accessible and do not expose raw error payloads.

### Harness follow-up tests to document, not execute in this dashboard-only run
- Shared/member capture happens after commit listing and before any worktree removal or branch deletion; tests assert call order.
- A teardown outcome that retains a worktree/branch still captures listed commits before returning.
- Target-entry commits are captured through the shared snapshot helper before the target-entry early return, with no worktree removal or branch deletion attempted.
- Target-entry commits from the lifecycle’s target-repository listing produce SHA-keyed artifacts just like shared/member commits.
- Artifacts are written to `session/commit-details/v1/{sha}.json` using a temporary file and rename; interrupted writes do not leave a partial final artifact.
- A patch within 256 KiB is complete; a patch exceeding 256 KiB is stored only as a `diff --git`-prefixed truncated patch.
- Exhausting the 8 MiB aggregate patch budget produces omitted patches while preserving file/commit metadata and marking snapshot `diffState: 'partial'`.
- Exceeding 500 changed files records no more than 500 file entries, sets `filesNotListed` accurately, and marks the snapshot partial.
- Total artifacts never exceed 10 MiB per run; metadata reserve is at most 2 MiB and patch payloads at most 8 MiB.
- When metadata cannot fit within the aggregate budget, the artifact is not written, commit hashes remain in the manifest, and a bounded snapshot-capture status is recorded.
- Capture failure or limit handling does not prevent normal worktree teardown, completion bookkeeping, or run reporting.

## Assumptions and acceptance

This plan authorizes dashboard changes only. The harness producer change is definitively out of scope. The dashboard may implement and test consumption of the V1 contract but cannot establish that new runs produce it.

Acceptance requires dashboard tests for active enumeration, completed-manifest compatibility, authorized snapshot fallback, file browsing/diffs, patch-state consistency, security/resource caps, active detail refresh stopping on completion, skeleton loading, and grouped uncommitted-only display. The documentation and final report must state that the harness follow-up remains outstanding and must **not** claim end-to-end durable finished-run diffs.