import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getRunCommits = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data/commits', () => ({ getRunCommits }))

const payload = {
  charter: 'team', run_id: 'run', status: 'complete',
  worktrees: [{ path: null, worktreePath: null, repoDir: null, commits: [], changes: [], state: 'empty' }],
  items: [], total: 0, page: 1, page_size: 25,
}
function params(charter = 'team', run_id = 'run') { return Promise.resolve({ charter, run_id }) }
async function invoke(url: string, p = params()) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/route')
  const response = await GET(new NextRequest(`http://localhost${url}`), { params: p })
  return { response, body: await response.json() }
}

beforeEach(() => {
  vi.resetModules()
  getRunCommits.mockReset()
  getRunCommits.mockResolvedValue(payload)
})

describe('paginated run commits route contract', () => {
  it('passes bounded page parameters to the data layer and returns items plus compatibility worktrees', async () => {
    const { response, body } = await invoke('/api/v0/runs/team/run/commits?page=2&page_size=1')
    expect(response.status).toBe(200)
    expect(body).toEqual(payload)
    expect(getRunCommits).toHaveBeenCalledWith('team', 'run', { page: 2, page_size: 1 })
  })

  it.each([
    '?page=0', '?page=-1', '?page=1.2', '?page=10001',
    '?page_size=0', '?page_size=-1', '?page_size=1.2', '?page_size=1001',
    '?page=1&page=2', '?page_size=10&page_size=20',
  ])('rejects malformed or duplicate pagination query %s before filesystem access', async (query) => {
    const { response } = await invoke(`/api/v0/runs/team/run/commits${query}`)
    expect(response.status).toBe(400)
    expect(getRunCommits).not.toHaveBeenCalled()
  })

  it('uses deterministic defaults when pagination is omitted', async () => {
    await invoke('/api/v0/runs/team/run/commits')
    expect(getRunCommits).toHaveBeenCalledWith('team', 'run', { page: 1, page_size: 25 })
  })
})
