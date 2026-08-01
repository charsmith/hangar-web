import { test, expect, type Page } from '@playwright/test'

const sha = 'a'.repeat(40)
const run = {
  charter: 'regression-charter', run_id: 'regression-run', kind: 'team', status: 'completed', result: 'success',
  task: 'browser regression', workDir: '/tmp', started: '2026-01-01T00:00:00Z', completed: '2026-01-01T00:01:00Z',
  lastActivityAt: '2026-01-01T00:01:00Z', steps: [], members: [], usage: null,
}
const commits = {
  charter: run.charter, run_id: run.run_id, status: 'complete', page: 1, page_size: 25, total: 1,
  worktrees: [
    { path: null, worktreePath: null, repoDir: null, state: 'ok', source: 'persisted', changes: [], commits: [{ hash: sha, subject: 'same commit', provenance: 'merged', contexts: [{ source: 'delivered', provenance: 'merged' }] }] },
    { path: null, worktreePath: null, repoDir: null, state: 'ok', source: 'persisted', changes: [], commits: [{ hash: sha, subject: 'same commit', provenance: 'branch', contexts: [{ source: 'branch', provenance: 'branch' }] }] },
  ],
  items: [{ hash: sha, subject: 'same commit', provenance: 'merged', contexts: [], worktreeIndex: 0, worktreePath: null, worktreeSource: 'persisted', timestamp: null, locations: [
    { worktreeIndex: 0, path: null, repoDir: null, locationSource: 'persisted', worktreeSource: 'persisted', provenance: 'merged', timestamp: null },
    { worktreeIndex: 1, path: null, repoDir: null, locationSource: 'persisted', worktreeSource: 'persisted', provenance: 'branch', timestamp: null },
  ] }],
}

async function interceptRunApi(page: Page) {
  await page.route('**/api/v0/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/commits')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(commits) })
    if (url.pathname.endsWith('/runs/regression-charter/regression-run')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(run) })
    if (url.pathname.endsWith('/stats')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ activeRuns: 0 }) })
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0 }) })
  })
}

test.describe('browser-level commit regressions', () => {
  test('shows one aggregate commit row even when compatibility worktrees repeat its SHA', async ({ page }) => {
    await interceptRunApi(page)
    await page.goto('/runs/regression-charter/regression-run?tab=commits')
    await expect(page.getByRole('heading', { name: /commits/i })).toBeVisible()
    await expect(page.getByText(sha)).toHaveCount(1)
    await expect(page.getByText(/compatibility snapshot/i)).toHaveCount(0)
  })

  test('renders unavailable commit details with safe diagnostics and no raw JSON', async ({ page }) => {
    await interceptRunApi(page)
    await page.route(`**/api/v0/runs/regression-charter/regression-run/commits/${sha}*`, (route) => route.fulfill({
      status: 503, contentType: 'application/json', body: JSON.stringify({ state: 'worktree-unavailable', source: 'none', inspectionSource: 'persisted', message: 'Diff unavailable', header: { sha, subject: 'same commit', provenance: 'merged' }, pathDiagnostics: { path: { value: null, reason: 'untrusted' } } }),
    }))
    await page.goto(`/runs/regression-charter/regression-run?tab=commits&commit=${sha}&worktree=0`)
    await expect(page.getByRole('heading', { name: /diff unavailable/i })).toBeVisible()
    await expect(page.getByText(sha)).toBeVisible()
    await expect(page.locator('body')).not.toContainText('"pathDiagnostics"')
  })
})

test.describe('live API smoke', () => {
  const charter = process.env.PLAYWRIGHT_LIVE_CHARTER
  const runId = process.env.PLAYWRIGHT_LIVE_RUN_ID
  test.skip(!charter || !runId, 'Set PLAYWRIGHT_LIVE_CHARTER and PLAYWRIGHT_LIVE_RUN_ID to run live GET smoke')

  test('loads a live run and commits GET endpoints', async ({ request }) => {
    const runResponse = await request.get(`/api/v0/runs/${encodeURIComponent(charter!)}/${encodeURIComponent(runId!)}`)
    expect(runResponse.ok()).toBeTruthy()
    const commitsResponse = await request.get(`/api/v0/runs/${encodeURIComponent(charter!)}/${encodeURIComponent(runId!)}/commits?page=1&page_size=25`)
    expect(commitsResponse.ok()).toBeTruthy()
  })
})
