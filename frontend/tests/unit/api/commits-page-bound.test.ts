import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getRunCommits = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data/commits', () => ({ getRunCommits }))

beforeEach(() => { vi.resetModules(); getRunCommits.mockReset() })

describe('commit list API resource bounds', () => {
  it('rejects page sizes over the 100-item service cap before loading run data', async () => {
    const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/route')
    const request = new NextRequest('http://localhost/api/v0/runs/team/run/commits?page=1&page_size=101')
    const response = await GET(request, { params: Promise.resolve({ charter: 'team', run_id: 'run' }) })
    expect(response.status).toBe(400)
    expect(getRunCommits).not.toHaveBeenCalled()
  })

  it('sanitizes unexpected data failures rather than returning filesystem or Git diagnostics', async () => {
    getRunCommits.mockRejectedValueOnce(new Error('git /private/repo stderr secret'))
    const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/commits/route')
    const request = new NextRequest('http://localhost/api/v0/runs/team/run/commits?page=1&page_size=100')
    const response = await GET(request, { params: Promise.resolve({ charter: 'team', run_id: 'run' }) })
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toMatch(/private|stderr|secret/)
  })
})
