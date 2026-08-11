import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const TOKEN = Buffer.alloc(32, 3).toString('base64url')
const SECRET = 'z'.repeat(64)
const ORIGIN = 'http://localhost:3100'
const RUNNER = 'https://private-runner.example:9443'
const signed = `operator.${createHmac('sha256', SECRET).update('operator').digest('base64url')}`
const RUNTIME_ENV_KEYS = ['RUNNER_CONTROL_MODE', 'CHARTER_BUILDER_RUNNER_URL', 'RUNNER_CONTROL_TOKEN', 'HANGAR_OPERATOR_SESSION_SECRET', 'HANGAR_PUBLIC_ORIGIN', 'HANGAR_RUNTIME_TIMEOUT_MS', 'HANGAR_DEV_OPERATOR_BOOTSTRAP', 'NODE_ENV'] as const
const originalRuntimeEnv = Object.fromEntries(RUNTIME_ENV_KEYS.map((key) => [key, process.env[key]])) as Record<(typeof RUNTIME_ENV_KEYS)[number], string | undefined>
function restoreRuntimeEnv() {
  for (const key of RUNTIME_ENV_KEYS) {
    const value = originalRuntimeEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

function configure() {
  Object.assign(process.env, { RUNNER_CONTROL_MODE: 'operator', CHARTER_BUILDER_RUNNER_URL: RUNNER, RUNNER_CONTROL_TOKEN: TOKEN, HANGAR_OPERATOR_SESSION_SECRET: SECRET, HANGAR_PUBLIC_ORIGIN: ORIGIN })
}
function request() {
  return new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/runs`, { method: 'POST', headers: { host: 'localhost:3100', origin: ORIGIN, 'content-type': 'application/json', 'idempotency-key': 'launch_1234', 'x-csrf-token': 'csrf', cookie: `hangar_operator_session=${signed}; hangar_runtime_csrf=csrf` }, body: JSON.stringify({ task: 'safe task' }) })
}

beforeEach(() => { vi.resetModules(); vi.restoreAllMocks(); configure() })
afterEach(() => restoreRuntimeEnv())
afterAll(() => restoreRuntimeEnv())

describe('charter-builder token and DTO security boundary', () => {
  it('sends the bearer token only to the fixed runner URL and never to browser-controlled destinations', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: true }), { status: 202, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    const { POST } = await import('@/app/api/v0/runtime/charter-builder/runs/route')
    const response = await POST(request())
    expect(response.status).toBe(202)
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe(`${RUNNER}/v1/charter-builder/requests/capability-probe` === url ? url : `${RUNNER}/v1/charter-builder/runs`)
      expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`)
      expect(url).not.toContain('safe task')
    }
    expect(JSON.stringify(await response.json())).not.toContain(TOKEN)
  })

  it('projects every runner response to the exact public DTO and strips task/path/manifest/error fields', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'request_1', charter: 'charter-builder', state: 'running', runner_ready: true, task: 'secret', path: '/private', manifest: '/private/manifest', error: 'stack trace', token: TOKEN }), { status: 200, headers: { 'content-type': 'application/json' } })))
    const { POST } = await import('@/app/api/v0/runtime/charter-builder/runs/route')
    const body = await (await POST(request())).json()
    expect(body).toEqual({ request_id: 'request_1', charter: 'charter-builder', state: 'running', runner_ready: true })
    expect(JSON.stringify(body)).not.toMatch(/secret|private|manifest|stack|token/)
  })

  it('does not expose runtime URL, token, or session secret in client-safe API/type modules', async () => {
    const [api, types] = await Promise.all([
      readFile(resolve(process.cwd(), 'src/lib/api.ts'), 'utf8'),
      readFile(resolve(process.cwd(), 'src/lib/types/runtime.ts'), 'utf8'),
    ])
    expect(api).not.toMatch(/RUNNER_CONTROL_TOKEN|HANGAR_OPERATOR_SESSION_SECRET|CHARTER_BUILDER_RUNNER_URL/)
    expect(api).not.toContain(RUNNER)
    expect(types).not.toMatch(/process\.env|server-only|RUNNER_CONTROL_TOKEN|HANGAR_OPERATOR_SESSION_SECRET/)
  })

  it('keeps bootstrap implementation server-only and does not place secrets in browser-safe source', async () => {
    const [api, types, browserTypes] = await Promise.all([
      readFile(resolve(process.cwd(), 'src/lib/api.ts'), 'utf8'),
      readFile(resolve(process.cwd(), 'src/lib/types/runtime.ts'), 'utf8'),
      readFile(resolve(process.cwd(), 'src/components/runtime/CharterBuilderLaunch.tsx'), 'utf8'),
    ])
    for (const source of [api, types, browserTypes]) {
      expect(source).not.toMatch(/RUNNER_CONTROL_TOKEN|HANGAR_OPERATOR_SESSION_SECRET|CHARTER_BUILDER_RUNNER_URL|HANGAR_DEV_OPERATOR_BOOTSTRAP/)
      expect(source).not.toMatch(/local-dev|signature|sessionSecret|runnerUrl/i)
    }
  })

  it('does not serialize the server runtime config in capability or launch responses', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: true, token: TOKEN, session_secret: SECRET, runner_url: RUNNER }), { status: 202, headers: { 'content-type': 'application/json' } })))
    const { POST } = await import('@/app/api/v0/runtime/charter-builder/runs/route')
    const body = await (await POST(request())).json()
    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain(TOKEN)
    expect(serialized).not.toContain(SECRET)
    expect(serialized).not.toContain(RUNNER)
    expect(body).toEqual({ request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: true })
  })
})
