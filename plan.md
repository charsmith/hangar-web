# PROJECT_TOTAL_COST_PLAN

## 1. Goal

Enhance `http://localhost:3100/projects` so every project card displays the aggregate cost incurred by that project’s runs. The UI will show one concise total, formatted with the existing cost formatter, with no token/member/model breakdown or tooltip.

This is a **pure Next.js filesystem-backed application**. There is no Python/FastAPI service, database, Pydantic model, `/health` endpoint, or Docker Compose addition required.

## 2. Existing Architecture and Evidence

- `frontend/src/app/projects/page.tsx`
  - Client component using `useProjects`.
  - Exports `ProjectCard`.
  - Displays run count, active count, success rate, and last-run date.
- `frontend/src/app/api/v0/projects/route.ts`
  - Force-dynamic App Router route.
  - Validates pagination and returns `listProjectsPage(...)` directly.
- `frontend/src/lib/api.ts`
  - `useProjects` fetches `PaginatedResponse<ProjectSummary>` through SWR.
  - Uses the existing non-polling `collectionConfig`.
- `frontend/src/lib/types/run.ts`
  - Defines `ProjectSummary`; it currently has no cost field.
  - `RunSummary` already exposes canonical terminal `cost: number | null` and optional active `liveCost?: number`.
- `frontend/src/lib/data/runs.ts`
  - Is marked `server-only`.
  - `getRunSnapshot()` materializes one `RunSummary` per valid run-artifact directory.
  - `toSummary()` centralizes team/chain cost semantics.
  - Active teams expose observed session/member cost as `liveCost`, with `cost` set to `null`.
  - Terminal teams/chains expose canonical cost in `cost`.
  - Failed/killed team summaries can use observed session cost as canonical `cost`.
  - `listProjectsPage()` already groups the shared snapshot by normalized project and is therefore the correct integration point.
- `frontend/src/lib/utils.ts`
  - `formatCost(number)` implements the existing `$0.00`, `<$0.01`, and two-decimal formatting convention.
- `frontend/src/components/ui/CostDisplay.tsx`
  - Also uses `formatCost`, but supports live labels and optional usage tooltips. Those extra semantics are not needed for a project aggregate.
- Existing tests:
  - `frontend/tests/unit/data/projects.test.ts`
  - `frontend/tests/unit/components/ProjectGroupingPages.test.tsx`
  - `frontend/tests/unit/api/project-routes.test.ts`
  - `frontend/tests/unit/api-project-hooks.test.tsx`
  - `frontend/tests/unit/data/live-cost.test.ts`
  - `frontend/tests/unit/utils.test.ts`

The repository declares Yarn 1.22.22 in `frontend/package.json`, strict TypeScript in `frontend/tsconfig.json`, Vitest/Testing Library, and Next.js App Router. Although project orientation calls the stack Next.js 15, the checked-in package currently pins `next`/`eslint-config-next` to `16.2.11`; implementation should follow the checked-in APIs without attempting a framework change.

## 3. Aggregate Cost Contract

Add the required field:

```ts
export interface ProjectSummary {
  project: string | null
  runCount: number
  activeRuns: number
  successRate: number
  totalCost: number
  lastRun?: string
}
```

`totalCost` semantics:

1. Aggregate all valid collected run records assigned to the project, including the `null`/Unassigned group.
2. For each run, select exactly one canonical amount:
   - Prefer `run.liveCost` when present, because it is the current observed amount for an active team.
   - Otherwise use `run.cost`.
3. Include the selected amount only when it is a finite, non-negative number.
4. Treat absent, `null`, malformed, negative, or non-finite selected values as zero.
5. Preserve an authoritative numeric zero as zero.
6. Do not round during aggregation; retain the numeric sum and round only through `formatCost` in the UI.
7. Do not separately sum:
   - `usage.total_cost`,
   - `usage.per_agent`,
   - member session JSONL entries,
   - chain step costs,
   - output/input files.

Those sources are already reconciled by `toSummary()` and `observedTeamCost()`. Re-reading or summing them in project aggregation would risk double counting. A completed team with both total and per-agent usage contributes only its canonical `run.cost`; an active team contributes only `run.liveCost`; a chain contributes only its top-level canonical cost.

Each valid artifact directory produces one `CollectedRun` in `collectRunSnapshot()`. Grouping `record.summary` once therefore also avoids counting the same run through both current `session/manifest.json` and legacy root `manifest.json`; `readRunManifest()` already selects one manifest representation.

## 4. Files to Modify

No new source files, test files, dependencies, API routes, or components are required.

### 4.1 `frontend/src/lib/types/run.ts`

Modify `ProjectSummary`:

- Add required `totalCost: number`.
- Keep it as a number rather than a formatted string so the API remains presentation-independent.
- Do not add cost-breakdown fields.

### 4.2 `frontend/src/lib/data/runs.ts`

Modify project aggregation around `listProjectsPage()`:

- Add a small typed internal helper, or equivalent inline logic, operating on:

```ts
Pick<RunSummary, 'cost' | 'liveCost'>
```

- The helper should choose `liveCost ?? cost`, validate `typeof value === 'number'`, `Number.isFinite(value)`, and `value >= 0`, and return zero otherwise.
- In `listProjectsPage()`, reduce each group’s `RunSummary[]` into `totalCost`.
- Include `totalCost` in every `ProjectSummary`, including Unassigned and groups with no usable cost.
- Continue deriving the data from `getRunSnapshot().records`; do not perform another filesystem traversal.
- Preserve current grouping, sorting, pagination, defensive cloning, activity count, success-rate, and latest-run behavior.

Suggested internal shape:

```ts
function projectRunCost(
  run: Pick<RunSummary, 'cost' | 'liveCost'>,
): number
```

No `any` should be introduced in production code.

### 4.3 `frontend/src/app/projects/page.tsx`

Modify the client page/card:

- Import `formatCost` from `@/lib/utils`.
- Optionally replace the inline prop annotation with an explicit local interface:

```ts
interface ProjectCardProps {
  project: ProjectSummary
}
```

- Render a concise stat such as:

```tsx
<span>{formatCost(project.totalCost)} total cost</span>
```

- Place it in the existing metadata grid near run count/active count so it is visible without expanding the card.
- Retain existing link behavior, accessible project label, and responsive grid.
- Do not pass usage data or use a breakdown tooltip.
- Do not label the aggregate as “live”; the value is a project total that may include both terminal canonical costs and currently observed active costs.
- Keep existing skeleton/error/empty/pagination behavior unchanged.

Using `formatCost` directly is preferable to `CostDisplay` here because the requested surface is a single aggregate with no live annotation or breakdown behavior.

### 4.4 `frontend/tests/unit/data/projects.test.ts`

Add failing data-layer tests before implementation and update relevant expectations to account for required `totalCost`.

Production behavior to test:

- Mixed team, chain, failed/killed, and active summaries aggregate into the correct per-project total.
- A run contributes only one canonical amount, even when its manifest contains both total and lower-level cost sources.
- Active `liveCost` is included once rather than ignored or added to another manifest cost.
- Missing/null, malformed, negative, and non-finite-equivalent persisted values contribute zero and never turn `totalCost` into `NaN`, a string, or a negative number.
- Unassigned runs receive their own numeric total.
- Project totals are computed across the full project group before project-row pagination.
- Existing snapshot reuse and defensive-copy behavior remains intact.

Tests should use `toBeCloseTo` for decimal sums where floating-point addition is involved.

### 4.5 `frontend/tests/unit/components/ProjectGroupingPages.test.tsx`

Update the project hook fixtures to include required `totalCost` values and add UI assertions:

- A non-zero project total uses existing two-decimal formatting.
- A zero total renders `$0.00`.
- The card shows only the aggregate cost text and no “Cost breakdown” content.
- Existing navigation, pagination, loading, error, and empty-state assertions remain unchanged.

## 5. Files Intentionally Left Unchanged

### `frontend/src/app/api/v0/projects/route.ts`

No implementation change is necessary. It already returns the complete typed object produced by `listProjectsPage()`. Once `ProjectSummary.totalCost` is added in the data layer, the JSON response automatically includes it.

Maintain:

```text
GET /api/v0/projects?page={page}&page_size={page_size}
→ {
    items: ProjectSummary[],
    total: number,
    page: number,
    page_size: number
  }
```

No pagination or endpoint contract change beyond the additive `items[].totalCost` field.

### `frontend/src/lib/api.ts`

No implementation change is necessary. `useProjects` already uses:

```ts
PaginatedResponse<ProjectSummary>
```

The updated interface propagates the additive field through SWR without a new hook or fetcher.

Retain the existing non-polling collection configuration. This keeps the enhancement aligned with established projects-page behavior and avoids disturbing the explicit tests that project collections do not poll. Active costs are refreshed when the projects API is requested/revalidated, but the page will not continuously update them in-place.

### `frontend/src/components/ui/CostDisplay.tsx` and `frontend/src/lib/utils.ts`

No changes. Reuse `formatCost` exactly as implemented and do not alter global formatting behavior.

### API and hook tests

`frontend/tests/unit/api/project-routes.test.ts` and `frontend/tests/unit/api-project-hooks.test.tsx` should not require production-driven changes because neither route forwarding nor SWR key/config behavior changes. An API pass-through assertion populated entirely from the mocked `listProjectsPage` would already pass before implementation and would not be a useful red TDD test.

## 6. Component and Boundary Design

### Server-only boundary

`frontend/src/lib/data/runs.ts` remains the only layer that reads and aggregates filesystem artifacts. Project-cost calculation belongs here because:

- It has access to normalized canonical run summaries.
- It prevents client duplication of business rules.
- It ensures every consumer of `/api/v0/projects` receives the same total.
- It can reuse the existing snapshot/cache without extra filesystem work.

### API boundary

`GET /api/v0/projects` serializes the paginated `ProjectSummary` result. It must not format currency.

### SWR boundary

`useProjects` continues to return:

```ts
ReturnType<
  typeof useSWR<PaginatedResponse<ProjectSummary>>
>
```

No client-side aggregation should be added because the page receives only one page of project rows and should not need raw runs.

### Client component boundary

`ProjectsPage` remains a client component because it owns pagination state and calls the SWR hook. `ProjectCard` remains a presentational child using a typed `ProjectSummary`. Currency formatting is presentation logic and is applied only in the card.

No Server Component conversion is appropriate for this small enhancement.

## 7. TDD Breakdown

Write these failing test cases before production implementation:

1. **`frontend/tests/unit/data/projects.test.ts` — “aggregates one canonical cost per run for each project, including active live cost”**
   - Create completed team, chain, terminal failed/killed, and active team runs for one project.
   - Give lower-level/per-agent/step data values that would expose accidental double counting.
   - Assert the project’s `totalCost` equals the sum of only `liveCost ?? cost` once per run.

2. **`frontend/tests/unit/data/projects.test.ts` — “returns zero for missing or unusable project costs without corrupting valid totals”**
   - Cover missing/null cost, malformed runtime team total, negative cost, and a valid sibling cost.
   - Assert invalid amounts add zero, valid amounts remain included, and the result is a finite non-negative number.

3. **`frontend/tests/unit/data/projects.test.ts` — “aggregates an independent total for Unassigned runs”**
   - Include cost-bearing assigned and unassigned runs.
   - Assert `project: null` receives only the unassigned aggregate.

4. **`frontend/tests/unit/data/projects.test.ts` — “calculates complete project totals before paginating project rows”**
   - Put multiple runs in a project and request a project page size smaller than the number of project groups.
   - Assert the returned project row still contains the total across all of that project’s runs.

5. **`frontend/tests/unit/components/ProjectGroupingPages.test.tsx` — “renders each project’s formatted total cost without a breakdown”**
   - Supply a decimal total and a zero total through the mocked `useProjects`.
   - Assert `$12.35 total cost` and `$0.00 total cost`.
   - Assert no “Cost breakdown” UI is rendered.

Existing project aggregation/card tests should also be updated so all mocked `ProjectSummary` objects satisfy the new required field.

## 8. Validation Commands

Use Yarn from `frontend/`.

### Red/green focused checks

```bash
cd frontend
yarn test:run tests/unit/data/projects.test.ts
yarn test:run tests/unit/components/ProjectGroupingPages.test.tsx
```

### Related regression checks

```bash
cd frontend
yarn test:run \
  tests/unit/data/projects.test.ts \
  tests/unit/data/live-cost.test.ts \
  tests/unit/api/project-routes.test.ts \
  tests/unit/api-project-hooks.test.tsx \
  tests/unit/components/ProjectGroupingPages.test.tsx \
  tests/unit/utils.test.ts
```

### Broader validation

```bash
cd frontend
yarn typecheck
yarn lint
yarn test:run
yarn test:coverage
yarn build
```

Playwright is not required for this isolated card enhancement unless the project’s normal release gate mandates it. If used with the expected server/fixture setup:

```bash
cd frontend
yarn test:e2e
```

## 9. Dependencies and Package Management

- Add no dependencies.
- Use existing `formatCost`.
- Use Yarn 1.22.22 for frontend commands.
- No `uv`, Python package, FastAPI, Pydantic, database, or container-service changes.

## 10. Risks and Mitigations

### Double counting

**Risk:** Summing team totals, member usage, session events, or chain steps again at project level.

**Mitigation:** Aggregate only one already-normalized `RunSummary` amount per `CollectedRun`, using `liveCost ?? cost`.

### Malformed filesystem data

**Risk:** Team usage is not exhaustively runtime-validated before all summary paths; an unexpected string, negative value, or non-finite value could corrupt a reduce.

**Mitigation:** Validate the selected summary amount during project aggregation and treat unusable values as zero.

### Active-cost freshness

**Risk:** `useProjects` is intentionally non-polling, so an already-open projects page does not continuously advance active-run totals.

**Mitigation:** Preserve current collection conventions and scope. The server snapshot refreshes live cost on subsequent API requests/revalidation. Do not alter polling behavior for this small enhancement.

### Floating-point display

**Risk:** Decimal additions may contain binary floating-point residue.

**Mitigation:** Preserve full numeric aggregation and apply the existing `formatCost` only in the UI; use `toBeCloseTo` in data tests.

### Unrelated changes

**Risk:** Broad refactoring of run cost parsing or project page layout could disturb mature behavior.

**Mitigation:** Limit production edits to `ProjectSummary`, `listProjectsPage`, and project-card rendering. Do not change run-level cost precedence, API pagination, SWR configuration, or shared formatting.

## 11. Assumptions and Open Questions

- “Runs/artifacts” refers to the run-artifact directories already represented by `CollectedRun`, not arbitrary files such as `input.md` or `output.md`, which carry no independent canonical cost.
- Total spent should include observed cost for active runs because it has already been incurred. If product intent is terminal-only accounting, the reducer would instead use only `run.cost`; current run UI conventions favor `liveCost ?? cost`.
- Missing or malformed cost means “no usable recorded amount” and contributes zero rather than making the entire project total unavailable.
- A zero-cost project should explicitly display `$0.00`, not a dash.
- No cost breakdown, tooltip, model split, token details, or “live” badge should be introduced.

## 12. Confidence

**High.** The project already has a centralized project aggregation function and canonical run-summary cost fields. The enhancement is additive and can be implemented without new routes, hooks, dependencies, or filesystem traversals.
