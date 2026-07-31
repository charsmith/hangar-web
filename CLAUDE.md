# hangar-web — pi Charter Run Dashboard

A read-only dashboard for browsing and analyzing pi charter run data. Reads directly from the filesystem via server-side Next.js API routes — no database, no separate backend.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| UI | React 19 |
| Styling | Tailwind CSS v4 (`@import "tailwindcss"` + `@theme {}`) |
| Language | TypeScript (strict) |
| Package manager | Yarn (corepack) |
| Container | Docker Compose (dev bind-mount, prod standalone) |
| Testing | Vitest + Testing Library |
| Charts | Recharts |
| Markdown | react-markdown + remark-gfm + rehype-sanitize |

---

## Data Access Model

The app reads **directly from the filesystem** — no database, no ORM.

Three directories are configured via environment variables:

| Env var | Default | Contains |
|---|---|---|
| `AGENT_TEAMS_DIR` | `/data/agent-teams` | Run directories (`{charter}/{run_id}/manifest.json`, `input.md`, `output.md`) |
| `CHARTERS_DIR` | `/data/charters` | Charter YAML files (`{name}.yaml`) |
| `AGENTS_DIR` | `/data/agents` | Agent definition markdown files (`{name}.md`) |
| `HANGAR_TRUSTED_REPO_ROOTS` | `/data` | Colon-separated absolute repository roots allowed for live Git commit inspection |

All filesystem reads are in `frontend/src/lib/data/` and marked `'server-only'` — they run only in API routes and Server Components, never in the browser.

---

## Development via pi Team

When implementing features or making code changes, use the **`nextjs-builder`** charter team rather than editing files directly. It runs a full Plan→Critic→Test→Implement→Review cycle.

```
run_charter("nextjs-builder", "<your task>", target_dir="/Users/charsmith/code/hacking/hangar-web")
```

Or via the pi TUI: `/run nextjs-builder` with the task description.

Always supply `target_dir` pointing to this repo so the team reads `CLAUDE.md` and the existing codebase before planning.

---

## Dev Workflow

### Docker (recommended — hot reload via bind mount)

```bash
# Copy env defaults
cp .env.example .env

# Start with hot reload
make dev        # docker compose up

# Rebuild image (after package.json changes)
make build
```

The app is served at **http://localhost:3100**.

Source code is bind-mounted into the container so Next.js Turbopack hot-reload works without rebuilding.  
`node_modules` and `.next` are named volumes, isolated from the host.

### Local (without Docker)

```bash
make install    # yarn install in frontend/
cd frontend
AGENT_TEAMS_DIR=~/path/to/agent-teams \
CHARTERS_DIR=~/path/to/charters \
AGENTS_DIR=~/path/to/agents \
yarn dev
```

---

## Make Commands

| Command | What it does |
|---|---|
| `make dev` | Start Docker Compose dev server (port 3100) |
| `make build` | Build Docker image |
| `make test` | Run Vitest unit tests |
| `make lint` | ESLint via Next.js lint |
| `make typecheck` | `tsc --noEmit` |
| `make install` | `yarn install` in frontend/ |

---

## Architecture

### App Router layout

```
frontend/src/app/
  layout.tsx              # Root layout — AppShell wrapping
  page.tsx                # / — Dashboard (KPIs + charts + recent runs)
  runs/
    page.tsx              # /runs — Paginated, filterable run list
    [charter]/[run_id]/
      page.tsx            # /runs/{charter}/{run_id} — Run detail tabs
  charters/
    page.tsx              # /charters — Charter browser grid
    [name]/
      page.tsx            # /charters/{name} — Charter detail + run history
  api/v0/
    stats/route.ts        # GET /api/v0/stats
    runs/route.ts         # GET /api/v0/runs?charter=&search=&limit=&offset=
    runs/[charter]/[run_id]/route.ts         # GET /api/v0/runs/{c}/{r}
    runs/[charter]/[run_id]/input/route.ts   # GET raw input markdown
    runs/[charter]/[run_id]/output/route.ts  # GET raw output markdown
    charters/route.ts                        # GET /api/v0/charters
    charters/[name]/route.ts                 # GET /api/v0/charters/{name}
```

### Data flow

```
Browser (React)
  └─ SWR hooks (src/lib/api.ts)
       └─ /api/v0/* (Next.js route handlers)
            └─ src/lib/data/runs.ts   ← server-only
            └─ src/lib/data/charters.ts ← server-only
                 └─ filesystem (AGENT_TEAMS_DIR, CHARTERS_DIR, AGENTS_DIR)
```

Client components use SWR for data fetching and caching.  
Server components call data functions directly (where used).

### Key files

| File | Purpose |
|---|---|
| `src/lib/types/run.ts` | All run/manifest TypeScript types |
| `src/lib/types/charter.ts` | Charter + agent TypeScript types |
| `src/lib/data/runs.ts` | Server-only filesystem read functions |
| `src/lib/data/charters.ts` | Server-only charter/agent read functions |
| `src/lib/api.ts` | Client-side SWR fetch wrappers |
| `src/lib/utils.ts` | `cn()` helper + formatting utilities |
| `src/components/shell/AppShell.tsx` | Top nav + sidebar layout |
| `src/components/ui/` | Shared low-level components |
| `src/components/runs/` | Run-specific components |
| `src/components/charts/` | Recharts wrappers |

---

## UX Principles

- **Click-first**: every run/charter is a link; no modals required to see content
- **Skeletons not spinners**: use skeleton placeholders while data loads
- **Dark by default**: the theme is dark-only (`oklch` palette in globals.css)
- **Outcome colors**: success=green, error=red, partial=yellow, running=blue (pulsing)
- **Cost transparency**: always show cost; include breakdown on hover
- **Responsive**: sidebar collapses on narrow viewports

---

## Charter cleanup authorization

Charter deletion is an explicitly authorized filesystem and Git mutation. `DELETE /api/v0/charters/[name]/runs` is the only cleanup endpoint and requires a fresh preview plus explicit confirmation. `DELETE /api/v0/charters/[name]` is not authorized and returns `405 Allow: GET`. Cleanup may commit removals in configured repositories and delete the selected run-artifact directory; partial failures are reported per repository. Deployments should restrict access to trusted operators and maintain repository/filesystem backups.

## Adding Features

Follow this pattern for any new data-backed feature:

1. **Type** — add/extend types in `src/lib/types/`
2. **Data** — add server-only function in `src/lib/data/`
3. **API route** — wire it up in `src/app/api/v0/`
4. **SWR hook** — add fetcher in `src/lib/api.ts`
5. **Component** — build UI in `src/components/`
6. **Page** — add/update page in `src/app/`
7. **Test** — unit test the data function in `tests/unit/`

---

## Port

The dev server runs at **http://localhost:3100** (mapped from container port 3000).
