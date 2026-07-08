# hangar-web — Build Plan

A living document tracking what's done and what's next.

---

## Step 1 — Scaffold ✅ (done)

**Goal**: Runnable project with all config wired up, stubbed pages, and a real data layer skeleton.

Deliverables:
- [x] Next.js 15 App Router + Tailwind v4 + TypeScript
- [x] Docker Compose dev setup (bind-mounted data dirs, named node_modules volume)
- [x] `CLAUDE.md` and `plan.md` at project root
- [x] All TypeScript types for run manifests and charters
- [x] Server-only data layer (`runs.ts`, `charters.ts`) — real filesystem reads
- [x] All API routes (`/api/v0/stats`, `/api/v0/runs`, `/api/v0/charters`, detail routes)
- [x] Client SWR fetcher wrappers (`src/lib/api.ts`)
- [x] AppShell (top nav + sidebar) with navigation
- [x] Dashboard page (`/`) — KPI cards + chart placeholders + recent runs table
- [x] Run list page (`/runs`) — table with search/filter placeholders
- [x] Run detail page (`/runs/[charter]/[run_id]`) — tabs: Overview, Input, Output, Members, Charter
- [x] Charter browser page (`/charters`) — card grid
- [x] Charter detail page (`/charters/[name]`) — YAML view + run history
- [x] Shared components: OutcomeBadge, CostDisplay, DurationDisplay, MarkdownRenderer, SkeletonCard
- [x] Vitest setup + at least one passing unit test
- [x] `Makefile` with dev/build/test/lint/typecheck targets

---

## Step 2 — Real Data Layer

**Goal**: Harden the data layer; make every page show real data.

Tasks:
- [ ] `listRuns` — add proper sorting (newest-first), full search (task text + run_id), outcome filtering
- [ ] `getStats` — implement per-day bucketing for charts (last 14 days), real success rate calc
- [ ] `listCharters` — parse YAML with `js-yaml`, extract description/kind/members from charter schema
- [ ] Error boundary around every page (show friendly message on filesystem errors)
- [ ] `RunsTable` — wire up real SWR data, real pagination with URL search params
- [ ] Charter filter dropdown — populate from real charter list
- [ ] Loading states — replace raw `loading...` with `SkeletonCard` and skeleton rows
- [ ] Add `cache: 'no-store'` vs ISR strategy per route (run detail = static; run list = dynamic)
- [ ] Unit tests: `listRuns`, `getStats`, `getCharter` with fixture data

---

## Step 3 — Dashboard Polish

**Goal**: Dashboard becomes the go-to at-a-glance view.

Tasks:
- [ ] `RunsPerDayChart` — Recharts `BarChart` with stacked outcome colors, real data
- [ ] `CostPerDayChart` — Recharts `AreaChart` with gradient fill, real data
- [ ] `RunsByCharterChart` — horizontal `BarChart` top-10, click → filter runs
- [ ] KPI card animations — count-up animation on load (CSS or framer-motion)
- [ ] "Active runs" polling — SWR `refreshInterval: 5000` for runs without `completed`
- [ ] Active runs badge on sidebar "Active" link
- [ ] Responsive layout — 2-col KPIs on mobile, 4-col on desktop
- [ ] Empty state — friendly illustration when no runs exist yet

---

## Step 4 — Run Detail Polish

**Goal**: Run detail page becomes fully featured.

Tasks:
- [ ] `MarkdownRenderer` — full code highlighting via react-syntax-highlighter (Prism)
- [ ] Output tab — handle very large output.md files gracefully (virtual scroll or pagination)
- [ ] Charter tab — show charter YAML with syntax highlighting; link to charter detail page
- [ ] Members tab — expandable rows showing full agent definition (from `AGENTS_DIR/{agent}.md`)
- [ ] Charter diff viewer — if `charter_commit` is set, show git diff of charter at that commit vs current
- [ ] Copy buttons on code blocks
- [ ] "Open worktree" hint — if `worktree` path is set, show the path prominently
- [ ] Breadcrumb navigation (Dashboard → Charter → Run)
- [ ] `JsonViewer` — collapsible raw manifest JSON in a drawer/modal

---

## Step 5 — Search & Command Palette

**Goal**: Fast navigation across all runs and charters.

Tasks:
- [ ] `cmdk` command palette — cmd+K opens a fuzzy search across recent runs + charters
- [ ] Full-text search in `/runs` — debounced URL param, searches task text
- [ ] Charter autocomplete filter in run list
- [ ] Search results highlight matched text
- [ ] Keyboard shortcuts: `g d` → Dashboard, `g r` → Runs, `g c` → Charters
- [ ] URL state — search/filter state lives in URL params (shareable links)

---

## Step 6 — Charter Editor Integration (Future)

**Goal**: Bridge back to pi to launch new charter runs from the dashboard.

Tasks:
- [ ] "Run this charter" button → opens modal with task input
- [ ] POST to a new `/api/v0/runs` route that triggers `pi run-charter` (if pi CLI available)
- [ ] WebSocket or SSE stream for live run output while running
- [ ] Or: deep-link to the pi TUI with a pre-filled task (if pi supports URL scheme)
- [ ] Charter YAML editor (Monaco or CodeMirror) with schema validation
- [ ] Save updated charter YAML back to `CHARTERS_DIR`

---

## Step 7 — Production Build + Auth (Future)

**Goal**: Make hangar-web deployable on a server.

Tasks:
- [ ] `next build` produces `output: 'standalone'` Docker image
- [ ] Health check endpoint `/api/health`
- [ ] Optional basic auth (middleware + env `HANGAR_PASSWORD`)
- [ ] Or: Tailscale / SSH tunnel strategy (document it)
- [ ] Sentry or similar error tracking (optional)
- [ ] Lighthouse audit — accessibility, performance
- [ ] README with deployment instructions
