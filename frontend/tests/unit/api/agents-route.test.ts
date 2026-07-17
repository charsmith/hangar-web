/**
 * Tests for GET /api/v0/runs/[charter]/[run_id]/agents
 * and GET /api/v0/runs/[charter]/[run_id]/agents/[cname]
 *
 * RED phase — route files do not exist yet, all tests will fail.
 */
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getRun } = vi.hoisted(() => ({ getRun: vi.fn() }))
const { getAgentSessions, getAgentSession } = vi.hoisted(() => ({
  getAgentSessions: vi.fn(),
  getAgentSession: vi.fn(),
}))

vi.mock('@/lib/data/runs', () => ({ getRun }))
vi.mock('@/lib/data/sessions', () => ({ getAgentSessions, getAgentSession }))

const BASE_RUN = {
  charter: 'test-charter',
  run_id: 'run-001',
  kind: 'team',
  task: 'test task',
  status: 'completed',
  result: 'success',
  members: [],
}

function makeRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost${path}`)
}

async function invokeAgentsList(charter: string, runId: string) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/agents/route')
  const request = makeRequest(`/api/v0/runs/${charter}/${runId}/agents`)
  const response = await GET(request, { params: Promise.resolve({ charter, run_id: runId }) })
  return { response, body: (await response.json()) as Record<string, unknown> }
}

async function invokeAgentDetail(charter: string, runId: string, cname: string) {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/agents/[cname]/route')
  const request = makeRequest(`/api/v0/runs/${charter}/${runId}/agents/${cname}`)
  const response = await GET(request, {
    params: Promise.resolve({ charter, run_id: runId, cname }),
  })
  return { response, body: (await response.json()) as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  getRun.mockReset().mockReturnValue(BASE_RUN)
  getAgentSessions.mockReset().mockReturnValue([])
  getAgentSession.mockReset().mockReturnValue(null)
})

describe('GET /api/v0/runs/[charter]/[run_id]/agents', () => {
  it('returns 200 with { agents: [] } for a team run with no session files', async () => {
    getRun.mockReturnValue(BASE_RUN)
    getAgentSessions.mockReturnValue([])
    const { response, body } = await invokeAgentsList('test-charter', 'run-001')
    expect(response.status).toBe(200)
    expect(body).toEqual({ agents: [] })
  })

  it('returns 404 when run not found (getRun returns null)', async () => {
    getRun.mockReturnValue(null)
    const { response } = await invokeAgentsList('test-charter', 'missing-run')
    expect(response.status).toBe(404)
  })

  it('returns 500 on unexpected error from getAgentSessions', async () => {
    getRun.mockReturnValue(BASE_RUN)
    getAgentSessions.mockImplementation(() => {
      throw new Error('Unexpected filesystem error')
    })
    const { response } = await invokeAgentsList('test-charter', 'run-001')
    expect(response.status).toBe(500)
  })
})

describe('GET /api/v0/runs/[charter]/[run_id]/agents/[cname]', () => {
  it('returns 200 with AgentSession data when agent is found', async () => {
    const agentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: 'claude-opus-4-5',
      messages: [],
      entryCount: 0,
    }
    getRun.mockReturnValue(BASE_RUN)
    getAgentSession.mockReturnValue(agentSession)
    const { response, body } = await invokeAgentDetail('test-charter', 'run-001', 'coordinator')
    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
    })
  })

  it('returns 404 when getAgentSession returns null', async () => {
    getRun.mockReturnValue(BASE_RUN)
    getAgentSession.mockReturnValue(null)
    const { response } = await invokeAgentDetail('test-charter', 'run-001', 'no-such-agent')
    expect(response.status).toBe(404)
  })

  it('returns 500 on unexpected error from getAgentSession', async () => {
    getRun.mockReturnValue(BASE_RUN)
    getAgentSession.mockImplementation(() => {
      throw new Error('Disk read failure')
    })
    const { response } = await invokeAgentDetail('test-charter', 'run-001', 'coordinator')
    expect(response.status).toBe(500)
  })
})
