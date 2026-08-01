import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getCommitDetail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data/commitDetails', () => ({ getCommitDetail }))
const sha = 'a'.repeat(40)
const otherSha = 'b'.repeat(40)
function request(query: string) { return new NextRequest(`http://localhost/api/v0/runs/team/run/commits/${sha}${query}`) }
function routeParams(hash = sha) { return Promise.resolve({ charter: 'team', run_id: 'run', hash }) }
async function invoke(query: string, hash = sha) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/[hash]/route')
  const response = await GET(request(query), { params: routeParams(hash) })
  return { response, body: await response.json() }
}

beforeEach(() => {
  vi.resetModules()
  getCommitDetail.mockReset()
  getCommitDetail.mockResolvedValue({ state: 'empty', source: 'live', header: { sha }, files: [], uncommittedChanges: [] })
})

describe('commit detail path/query alias contract', () => {
  it('accepts exactly one matching full-SHA commit alias and passes that selector through', async () => {
    const { response } = await invoke(`?worktree=0&commit=${sha}`)
    expect(response.status).toBe(200)
    expect(getCommitDetail).toHaveBeenCalledWith('team', 'run', sha, 0)
  })

  it.each([
    `?worktree=0&commit=${otherSha}`,
    `?worktree=0&commit=${sha}&commit=${sha}`,
    `?worktree=0&commit=short`,
    `?worktree=0&commit=../secret`,
  ])('rejects mismatched, duplicate, or invalid commit aliases: %s', async (query) => {
    const { response } = await invoke(query)
    expect(response.status).toBe(400)
    expect(getCommitDetail).not.toHaveBeenCalled()
  })

  it('rejects an invalid path hash even if a valid commit query alias is supplied', async () => {
    const { response } = await invoke(`?worktree=0&commit=${sha}`, 'not-a-full-sha')
    expect(response.status).toBe(400)
    expect(getCommitDetail).not.toHaveBeenCalled()
  })
})
