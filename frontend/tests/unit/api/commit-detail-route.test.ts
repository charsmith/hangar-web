import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getCommitDetail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data/commitDetails', () => ({ getCommitDetail }))
const sha = 'a'.repeat(40)
function request(url: string) { return new NextRequest(`http://localhost${url}`) }
function params(hash = sha, charter = 'team name', run_id = 'run/id') { return Promise.resolve({ charter, run_id, hash }) }
async function invoke(url = `/api/v0/runs/c%20name/r%2Fid/commits/${sha}?worktree=0`, p = params(sha, 'c', 'r')) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/[hash]/route')
  const response = await GET(request(url), { params: p }); return { response, body: await response.json() }
}
beforeEach(() => { vi.resetModules(); getCommitDetail.mockReset() })

describe('commit detail API route validation and state mapping', () => {
  it('decodes route components and bounded worktree query then returns live detail', async () => {
    const payload = { state: 'ok', source: 'live', header: { sha }, files: [], uncommittedChanges: [] }
    getCommitDetail.mockResolvedValue(payload)
    const { response, body } = await invoke()
    expect(response.status).toBe(200); expect(body).toEqual(payload); expect(getCommitDetail).toHaveBeenCalledWith('c', 'r', sha, 0)
  })
  it.each(['', '-1', '1.2', '+1', '999999999', '0&worktree=1'])('rejects malformed or duplicate worktree query %s before data access', async (value) => {
    const { response } = await invoke(`/api/v0/runs/c/r/commits/${sha}?worktree=${value}`)
    expect(response.status).toBe(400); expect(getCommitDetail).not.toHaveBeenCalled()
  })
  it('rejects abbreviated and option-injection hashes before data access', async () => {
    for (const hash of ['a'.repeat(8), '--output=/tmp/x', '../secret']) {
      const { response } = await invoke(`/api/v0/runs/c/r/commits/${encodeURIComponent(hash)}?worktree=0`, params(hash, 'c', 'r'))
      expect(response.status).toBe(400)
    }
    expect(getCommitDetail).not.toHaveBeenCalled()
  })
  it.each([
    ['empty', 200], ['persisted-only', 503], ['worktree-unavailable', 503], ['missing-commit', 404],
  ] as const)('maps %s envelope to documented HTTP status', async (state, status) => {
    getCommitDetail.mockResolvedValue({ state, source: state === 'empty' ? 'live' : 'none', message: 'safe', header: { sha } })
    const { response, body } = await invoke(`/api/v0/runs/c/r/commits/${sha}?worktree=0`, params(sha, 'c', 'r'))
    expect(response.status).toBe(status); expect(body.state).toBe(state)
  })
  it('maps missing runs to 404 and sanitizes unexpected errors', async () => {
    getCommitDetail.mockRejectedValueOnce(Object.assign(new Error('missing /secret'), { code: 'ENOENT' }))
    expect((await invoke(`/api/v0/runs/c/r/commits/${sha}?worktree=0`, params(sha, 'c', 'r'))).response.status).toBe(404)
    getCommitDetail.mockRejectedValueOnce(new Error('git /secret stderr --upload-pack=evil'))
    const { response, body } = await invoke(`/api/v0/runs/c/r/commits/${sha}?worktree=0`, params(sha, 'c', 'r'))
    expect(response.status).toBe(500); expect(JSON.stringify(body)).not.toMatch(/secret|stderr|upload-pack/)
  })
})
