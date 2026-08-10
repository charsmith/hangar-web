import { createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const TOKEN = Buffer.alloc(32, 7).toString('base64url')
const SECRET = 'a'.repeat(32)
const RUNNER = 'http://runner.internal:4010'
const RUNTIME_ENV_KEYS = ['RUNNER_CONTROL_MODE', 'CHARTER_BUILDER_RUNNER_URL', 'RUNNER_CONTROL_TOKEN', 'HANGAR_OPERATOR_SESSION_SECRET', 'HANGAR_PUBLIC_ORIGIN', 'HANGAR_RUNTIME_TIMEOUT_MS'] as const
const originalRuntimeEnv = Object.fromEntries(RUNTIME_ENV_KEYS.map((key) => [key, process.env[key]])) as Record<(typeof RUNTIME_ENV_KEYS)[number], string | undefined>
function restoreRuntimeEnv() {
  for (const key of RUNTIME_ENV_KEYS) {
    const value = originalRuntimeEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

function signedSession(value = 'operator') {
  const signature = createHmac('sha256', SECRET).update(value).digest('base64url')
  return `${value}.${signature}`
}
function request(session = signedSession()) {
  return new NextRequest('http://localhost:3100/', {
    headers: { cookie: `hangar_operator_session=${session}` },
  })
}
function configure(overrides: Record<string, string | undefined> = {}) {
  process.env.RUNNER_CONTROL_MODE = 'dev'
  process.env.CHARTER_BUILDER_RUNNER_URL = RUNNER
  process.env.RUNNER_CONTROL_TOKEN = TOKEN
  process.env.HANGAR_OPERATOR_SESSION_SECRET = SECRET
  process.env.HANGAR_PUBLIC_ORIGIN = 'http://localhost:3100'
  process.env.HANGAR_RUNTIME_TIMEOUT_MS = '1000'
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
  for (const key of RUNTIME_ENV_KEYS) delete process.env[key]
})

afterEach(() => restoreRuntimeEnv())
afterAll(() => restoreRuntimeEnv())

async function capability(input = request()) {
  const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
  return getCharterBuilderCapability(input)
}

describe('charter-builder runtime capability and safe configuration', () => {
  it.each([undefined, 'disabled', 'staging', 'DEV', 'operator '])('fails closed as disabled for mode %j', async (mode) => {
    configure({ RUNNER_CONTROL_MODE: mode })
    expect(await capability()).toEqual({ available: false, state: 'disabled' })
  })

  it('recognises only dev and operator as enabled modes', async () => {
    configure({ RUNNER_CONTROL_MODE: 'operator' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } })))
    expect(await capability()).toEqual({ available: true, state: 'available' })
  })

  it.each([
    ['missing URL', { CHARTER_BUILDER_RUNNER_URL: undefined }],
    ['relative URL', { CHARTER_BUILDER_RUNNER_URL: '/runner' }],
    ['URL with credentials', { CHARTER_BUILDER_RUNNER_URL: 'https://user:pass@example.test' }],
    ['URL with query', { CHARTER_BUILDER_RUNNER_URL: 'https://runner.test?token=secret' }],
    ['URL with fragment', { CHARTER_BUILDER_RUNNER_URL: 'https://runner.test/#x' }],
    ['missing token', { RUNNER_CONTROL_TOKEN: undefined }],
    ['short token', { RUNNER_CONTROL_TOKEN: Buffer.alloc(31, 1).toString('base64url') }],
    ['padded token', { RUNNER_CONTROL_TOKEN: `${TOKEN}=` }],
    ['non-canonical token', { RUNNER_CONTROL_TOKEN: 'not base64 url !!!' }],
    ['invalid base64 token', { RUNNER_CONTROL_TOKEN: 'not_base64_☃' }],
    ['invalid base64 round-trip token', { RUNNER_CONTROL_TOKEN: 'B'.repeat(43) }],
    ['missing session secret', { HANGAR_OPERATOR_SESSION_SECRET: undefined }],
  ] as const)('returns unconfigured for %s', async (_label, env) => {
    configure(env)
    expect(await capability()).toEqual({ available: false, state: 'unconfigured' })
  })

  it('rejects a pattern-valid unpadded base64url token with non-zero trailing bits', async () => {
    // 43 base64url characters decode to 32 bytes, but this token is not the
    // canonical round-trip encoding because its final sextet has trailing bits.
    configure({ RUNNER_CONTROL_TOKEN: 'B'.repeat(43) })
    expect(await capability()).toEqual({ available: false, state: 'unconfigured' })
  })

  it('rejects an invalid signed operator session without contacting the runner', async () => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(await capability(request('operator.invalid'))).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('accepts a canonical unpadded base64url token at the 32-byte boundary', async () => {
    configure({ RUNNER_CONTROL_TOKEN: Buffer.alloc(32, 255).toString('base64url') })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } })))
    expect((await capability()).state).toBe('available')
  })

  it('requires an exact HANGAR_PUBLIC_ORIGIN in non-local configuration', async () => {
    configure({ RUNNER_CONTROL_MODE: 'operator', HANGAR_PUBLIC_ORIGIN: undefined })
    expect(await capability()).toEqual({ available: false, state: 'unconfigured' })
  })

  it('maps a strict not-found probe response to the only available state', async () => {
    configure()
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found', internal: '/data/runs' }), { status: 404, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    const result = await capability()
    expect(result).toEqual({ available: true, state: 'available' })
    expect(fetch).toHaveBeenCalledWith(`${RUNNER}/v1/charter-builder/requests/capability-probe`, expect.objectContaining({ method: 'GET', headers: { Authorization: `Bearer ${TOKEN}` } }))
  })

  it('maps a ready strict DTO response to available and a not-ready DTO to unavailable', async () => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ request_id: 'capability-probe', charter: 'charter-builder', state: 'running', runner_ready: false }), { status: 200, headers: { 'content-type': 'application/json' } })))
    expect(await capability()).toEqual({ available: false, state: 'unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ request_id: 'capability-probe', charter: 'charter-builder', state: 'running', runner_ready: true }), { status: 200, headers: { 'content-type': 'application/json' } })))
    expect(await capability()).toEqual({ available: true, state: 'available' })
  })

  it.each([
    ['timeout', new Error('aborted')],
    ['network failure', new TypeError('network')],
  ])('maps %s to unavailable without exposing diagnostics', async (_label, failure) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure))
    const result = await capability()
    expect(result).toEqual({ available: false, state: 'unavailable' })
    expect(JSON.stringify(result)).not.toMatch(/aborted|network|runner|token/i)
  })

  it.each([401, 403, 500, 502])('maps non-success probe status %s to unavailable', async (status) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'secret detail' }), { status, headers: { 'content-type': 'application/json' } })))
    expect(await capability()).toEqual({ available: false, state: 'unavailable' })
  })

  it.each([
    ['non-json', new Response('not json', { status: 200 })],
    ['malformed DTO', new Response('{"request_id":"x"}', { status: 200, headers: { 'content-type': 'application/json' } })],
    ['wrong 404 body', new Response(JSON.stringify({ error: 'other' }), { status: 404, headers: { 'content-type': 'application/json' } })],
  ])('maps %s probe responses to unavailable', async (_label, response) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    expect(await capability()).toEqual({ available: false, state: 'unavailable' })
  })

  it.each(['NaN', 'Infinity', '-Infinity'])('uses the default bounded timeout for invalid timeout %s', async (timeout) => {
    configure({ HANGAR_RUNTIME_TIMEOUT_MS: timeout })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    await capability()
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('covers runner status mapping and safe URL construction branches', async () => {
    const { mapRunnerStatus, requestUrlFromParams } = await import('@/lib/runtime/charterBuilder')
    expect(mapRunnerStatus(200)).toBe(502)
    expect(mapRunnerStatus(429)).toBe(502)
    expect(mapRunnerStatus(500)).toBe(503)
    const config = { state: 'configured', mode: 'dev', runnerUrl: RUNNER, token: TOKEN, sessionSecret: SECRET, publicOrigin: 'http://localhost:3100', timeoutMs: 1000 } as const
    expect(requestUrlFromParams(config, 'request_1')).toBe(`${RUNNER}/v1/charter-builder/requests/request_1`)
    expect(requestUrlFromParams({ ...config, runnerUrl: null }, 'request_1')).toBeNull()
    expect(requestUrlFromParams(config, '%ZZabcdef')).toBeNull()
  })

  it('returns the runner response and parsed body through runnerRequest without exposing configuration', async () => {
    configure()
    const { getRuntimeConfig, runnerRequest } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    const result = await runnerRequest(config, `${RUNNER}/health`, { method: 'GET' })
    expect(result.response.status).toBe(200)
    expect(result.body).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledWith(`${RUNNER}/health`, expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }))
  })

  it('maps a malformed runnerRequest response body to null while preserving its status', async () => {
    configure()
    const { getRuntimeConfig, runnerRequest } = await import('@/lib/runtime/charterBuilder')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not-json', { status: 502, headers: { 'content-type': 'application/json' } })))
    const result = await runnerRequest(getRuntimeConfig(), `${RUNNER}/health`, { method: 'GET' })
    expect(result.response.status).toBe(502)
    expect(result.body).toBeNull()
  })

  it('never probes with POST and applies a bounded timeout even when configured outside bounds', async () => {
    configure({ HANGAR_RUNTIME_TIMEOUT_MS: '999999' })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    await capability()
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }))
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('exports the exact safe request ID grammar, including boundaries and fixed probe', async () => {
    const { isSafeCharterBuilderRequestId } = await import('@/lib/runtime/charterBuilder')
    expect(isSafeCharterBuilderRequestId('capability-probe')).toBe(true)
    expect(isSafeCharterBuilderRequestId('A2345678')).toBe(true)
    expect(isSafeCharterBuilderRequestId('a'.repeat(128))).toBe(true)
    expect(isSafeCharterBuilderRequestId('a234567')).toBe(false)
    expect(isSafeCharterBuilderRequestId('a'.repeat(129))).toBe(false)
    for (const value of ['', '-abcdefg', '_abcdefg', 'a/bcdefgh', 'a%2Fbcdefg', '../abcdef', 'a bbbbbb']) expect(isSafeCharterBuilderRequestId(value)).toBe(false)
  })
})
