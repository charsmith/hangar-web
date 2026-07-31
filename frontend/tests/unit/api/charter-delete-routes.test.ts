import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getCharterDeletableInfo: vi.fn(),
  executeCleanup: vi.fn(),
  getCharter: vi.fn(),
}))
vi.mock('@/lib/data/cleanup', () => ({
  getCharterDeletableInfo: mocks.getCharterDeletableInfo,
  executeCleanup: mocks.executeCleanup,
}))
vi.mock('@/lib/data/charters', () => ({ getCharter: mocks.getCharter }))

function failure(status: number, message: string) {
  return Object.assign(new Error(message), { status })
}

beforeEach(() => {
  vi.resetModules()
  Object.values(mocks).forEach((mock) => mock.mockReset())
})

async function preview(name: string) {
  const { GET } = await import('@/app/api/v0/charters/[name]/deletable/route')
  return GET(new NextRequest('http://localhost'), { params: Promise.resolve({ name }) })
}

async function remove(name: string, body: unknown) {
  const { DELETE } = await import('@/app/api/v0/charters/[name]/runs/route')
  return DELETE(
    new NextRequest('http://localhost', {
      method: 'DELETE',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    { params: Promise.resolve({ name }) }
  )
}

describe('charter deletion route taxonomy and DTO safety', () => {
  it('rejects DELETE on the base charter resource with 405 and never invokes cleanup', async () => {
    const { DELETE } = await import('@/app/api/v0/charters/[name]/route')
    const response = await DELETE(new NextRequest('http://localhost/charters/x', { method: 'DELETE' }), {
      params: Promise.resolve({ name: 'x' }),
    })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET')
    expect(mocks.executeCleanup).not.toHaveBeenCalled()
  })
  it.each(['../x', 'a/b', '/root'])(
    'returns 400 for unsafe preview name %s without invoking cleanup',
    async (name) => {
      const response = await preview(name)
      expect(response.status).toBe(400)
      expect(mocks.getCharterDeletableInfo).not.toHaveBeenCalled()
    }
  )

  it('returns 404 for a missing visible yaml/yml charter', async () => {
    mocks.getCharterDeletableInfo.mockImplementation(() => {
      throw failure(404, 'missing')
    })
    expect((await preview('missing')).status).toBe(404)
  })

  it('returns 409 for an unmappable or ambiguous visible charter', async () => {
    mocks.getCharterDeletableInfo.mockImplementation(() => {
      throw failure(409, 'conflict')
    })
    expect((await preview('conflict')).status).toBe(409)
  })

  it('returns a safe public preview without absolute/internal fields', async () => {
    mocks.getCharterDeletableInfo.mockReturnValue({
      runCount: 2,
      charter: { repo: 'hangar', path: 'charters/x.yml' },
      exclusiveAgents: [{ name: 'a', file: { repo: 'pi_agents', path: 'agents/a.md' } }],
      sharedAgents: [],
    })
    const response = await preview('x')
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body).toMatchObject({ charter: { repo: 'hangar', path: 'charters/x.yml' } })
    expect(JSON.stringify(body)).not.toMatch(/filePath|gitRoot|\/Users\//)
  })

  it.each([
    null,
    {},
    { deleteAgents: 'a', commitMessage: 'x' },
    { deleteAgents: [], commitMessage: '' },
  ])('returns 400 for malformed delete body %j', async (body) => {
    const response = await remove('x', body)
    expect(response.status).toBe(400)
    expect(mocks.executeCleanup).not.toHaveBeenCalled()
  })

  it('maps stale/shared/dirty conflicts to 409 without false success', async () => {
    mocks.executeCleanup.mockImplementation(() => {
      throw failure(409, 'stale selection')
    })
    const response = await remove('x', { deleteAgents: ['shared'], commitMessage: 'remove x' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('stale') })
  })

  it('returns typed non-2xx cleanup report for accepted git execution failure', async () => {
    mocks.executeCleanup.mockReturnValue({
      deletedRuns: false,
      partial: false,
      gitResults: [
        {
          repo: 'hangar',
          success: false,
          phase: 'commit',
          rollbackSucceeded: true,
          error: 'commit failed',
        },
      ],
    })
    const response = await remove('x', { deleteAgents: [], commitMessage: 'remove x' })
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({
      gitResults: [{ success: false, phase: 'commit', rollbackSucceeded: true }],
    })
  })

  it('makes YAML deletion mandatory and passes only selected agents and message', async () => {
    mocks.executeCleanup.mockReturnValue({
      deletedRuns: true,
      gitResults: [{ repo: 'hangar', success: true }],
      errors: [],
    })
    const response = await remove('x', {
      deleteAgents: ['a'],
      deleteCharterYaml: false,
      commitMessage: 'remove x',
    })
    expect(response.status).toBe(200)
    expect(mocks.executeCleanup).toHaveBeenCalledWith('x', {
      deleteAgents: ['a'],
      commitMessage: 'remove x',
    })
  })
})
