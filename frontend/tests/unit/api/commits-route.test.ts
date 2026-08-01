import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const getRunCommits = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data/commits', () => ({ getRunCommits }))
function req() { return new NextRequest('http://localhost/api/v0/runs/team/run/commits') }
const params = (charter = 'team', run_id = 'run') => Promise.resolve({ charter, run_id })
async function invoke(p = params()) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/route')
  const response = await GET(req(), { params: p }); return { response, body: await response.json() }
}
beforeEach(() => { vi.resetModules(); getRunCommits.mockReset(); getRunCommits.mockResolvedValue({ worktrees: [], items: [], total: 0, page: 1, page_size: 25, status: 'complete' }) })
describe('commits API route', () => {
  it('awaits Promise params and returns the exact paginated envelope', async () => {
    const payload = {
      worktrees: [{ path: null, worktreePath: null, repoDir: null, pathDiagnostics: { path: { value: null }, worktreePath: { value: null }, repoDir: { value: null } }, commits: [], changes: [], state: 'empty' }],
      items: [], total: 0, page: 1, page_size: 25, status: 'complete',
    }
    getRunCommits.mockResolvedValue(payload)
    const { response, body } = await invoke()
    expect(response.status).toBe(200); expect(body).toEqual(payload); expect(getRunCommits).toHaveBeenCalledWith('team', 'run', { page: 1, page_size: 25 })
    expect(body).toHaveProperty('items'); expect(body).toHaveProperty('total', 0); expect(body).toHaveProperty('page', 1); expect(body).toHaveProperty('page_size', 25)
  })
  it.each([
    ['../unsafe', 'run'], ['team', '../unsafe'], ['team', 'run?x=1'], ['team/', 'run'], ['', 'run'], ['team', ''],
  ])('rejects unsafe params with 400 before filesystem access (%s, %s)', async (charter, run_id) => {
    const { response } = await invoke(params(charter, run_id)); expect(response.status).toBe(400); expect(getRunCommits).not.toHaveBeenCalled()
  })
  it('returns 404 for a missing run', async () => { getRunCommits.mockRejectedValueOnce(Object.assign(new Error('missing'), { code: 'ENOENT' })); expect((await invoke()).response.status).toBe(404) })
  it('returns generic 500 and never leaks paths, stderr, or commands', async () => {
    getRunCommits.mockRejectedValueOnce(new Error('git /secret/repo stderr --upload-pack=evil'))
    const { response, body } = await invoke(); expect(response.status).toBe(500); expect(JSON.stringify(body)).not.toMatch(/secret|stderr|upload-pack|repo/)
  })
})
