import { createHmac } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const TOKEN = Buffer.alloc(32, 7).toString('base64url')
const SECRET = 'a'.repeat(64)
const RUNNER = 'http://runner.internal:4010'
const RUNTIME_ENV_KEYS = ['RUNNER_CONTROL_MODE', 'CHARTER_BUILDER_RUNNER_URL', 'RUNNER_CONTROL_TOKEN', 'HANGAR_OPERATOR_SESSION_SECRET', 'HANGAR_PUBLIC_ORIGIN', 'HANGAR_RUNTIME_TIMEOUT_MS', 'HANGAR_DEV_OPERATOR_BOOTSTRAP', 'NODE_ENV'] as const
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
    headers: { host: 'localhost:3100', cookie: `hangar_operator_session=${session}` },
  })
}

function rawHostRequest(host: string | null, url = 'http://localhost:4000/', extra: Record<string, string> = {}): Request {
  const values = new Map(Object.entries({
    ...(host === null ? {} : { host }),
    origin: 'http://localhost:4000',
    referer: 'http://localhost:4000/',
    'x-hangar-runtime-bootstrap': '1',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    ...extra,
  }))
  return { url, headers: { get: (name: string) => values.get(name.toLowerCase()) ?? null, has: (name: string) => values.has(name.toLowerCase()) } } as unknown as Request
}
function configure(overrides: Record<string, string | undefined> = {}) {
  process.env.RUNNER_CONTROL_MODE = 'dev'
  process.env.CHARTER_BUILDER_RUNNER_URL = RUNNER
  process.env.RUNNER_CONTROL_TOKEN = TOKEN
  process.env.HANGAR_OPERATOR_SESSION_SECRET = SECRET
  process.env.HANGAR_PUBLIC_ORIGIN = 'http://localhost:3100'
  process.env.HANGAR_RUNTIME_TIMEOUT_MS = '1000'
  process.env.HANGAR_DEV_OPERATOR_BOOTSTRAP = 'false'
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

describe('explicit local development bootstrap policy', () => {
  function bootstrapRequest(url = 'http://localhost:3100/api/v0/runtime/charter-builder/capability', headers: Record<string, string> = {}) {
    return new NextRequest(url, { headers: { host: new URL(url).host, 'x-hangar-runtime-bootstrap': '1', ...headers } })
  }

  it('keeps dev bootstrap disabled by default and reports that it is not enabled', async () => {
    configure()
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    expect(config.state).toBe('configured')
    expect(config.devOperatorBootstrap).toBe(false)
  })

  it('enables bootstrap only for the exact true value', async () => {
    for (const value of ['true', 'TRUE', ' true', '1', 'yes', 'true ']) {
      configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: value })
      const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
      expect(getRuntimeConfig().devOperatorBootstrap, value).toBe(value === 'true')
      vi.resetModules()
    }
  })

  it('rejects dev bootstrap in production and ignores it in operator mode', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', NODE_ENV: 'production' })
    let runtime = await import('@/lib/runtime/charterBuilder')
    expect(runtime.getRuntimeConfig().state).toBe('disabled')
    vi.resetModules()
    configure({ RUNNER_CONTROL_MODE: 'operator', HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', NODE_ENV: 'test' })
    runtime = await import('@/lib/runtime/charterBuilder')
    expect(runtime.getRuntimeConfig().devOperatorBootstrap).toBe(false)
  })

  it.each(['', undefined, 'https://localhost:3100/private', 'http://localhost:3100/?x=1', 'http://localhost:3100/#fragment', 'http://user:pass@localhost:3100/', 'http://192.168.1.2:3100/'])('treats invalid or non-loopback bootstrap public origins as unconfigured (%j)', async (origin) => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', HANGAR_PUBLIC_ORIGIN: origin })
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(getRuntimeConfig().state).toBe('unconfigured')
  })

  it.each([
    'http://localhost:3100/',
    'http://127.0.0.1:3100/',
    'http://[::1]:3100/',
  ])('accepts exact normalized loopback bootstrap origin %s', async (origin) => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', HANGAR_PUBLIC_ORIGIN: origin })
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(getRuntimeConfig()).toMatchObject({ state: 'configured', publicOrigin: new URL(origin).origin, devOperatorBootstrap: true })
  })

  it.each(['http://localhost.evil.example:3100/', 'http://127.0.0.1.evil.example:3100/', 'http://evil-localhost:3100/', 'http://lan.example:3100/'])('rejects loopback hostname lookalike %s', async (origin) => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', HANGAR_PUBLIC_ORIGIN: origin })
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(getRuntimeConfig().state).toBe('unconfigured')
  })

  it('accepts a safe top-level localhost navigation without Origin', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canRenderDevBootstrapNavigation } = await import('@/lib/runtime/charterBuilder')
    expect(canRenderDevBootstrapNavigation(bootstrapRequest('http://localhost:3100/', { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }), getRuntimeConfig())).toBe(true)
  })

  it.each([
    ['non-loopback host', 'http://localhost.evil.example:3100/'],
    ['mismatched origin', 'http://localhost:3100/'],
  ])('rejects unsafe top-level navigation (%s)', async (_label, url) => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canRenderDevBootstrapNavigation } = await import('@/lib/runtime/charterBuilder')
    const headers = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', ...(url.endsWith('/') ? { origin: 'https://evil.example' } : {}) }
    expect(canRenderDevBootstrapNavigation(bootstrapRequest(url, headers), getRuntimeConfig())).toBe(false)
  })

  it('accepts exact Origin or exact Referer browser proof for capability bootstrap', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, { origin: 'http://localhost:3100', 'sec-fetch-mode': 'cors' }), config)).toBe(true)
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, { referer: 'http://localhost:3100/' }), config)).toBe(true)
  })

  it('requires the shared bootstrap marker with the exact header name and value', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    const proof = { host: 'localhost:3100', origin: 'http://localhost:3100', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }
    expect(canBootstrapDevOperatorSession(new NextRequest('http://localhost:3100/', { headers: proof }), config)).toBe(false)
    expect(canBootstrapDevOperatorSession(new NextRequest('http://localhost:3100/', { headers: { ...proof, 'x-hangar-runtime-bootstrap': '0' } }), config)).toBe(false)
    expect(canBootstrapDevOperatorSession(new NextRequest('http://localhost:3100/', { headers: { ...proof, 'X-Hangar-Runtime-Bootstrap': '1' } }), config)).toBe(true)
  })

  it('requires same-origin fetch metadata when Origin and Referer are absent', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, {}), config)).toBe(false)
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }), config)).toBe(true)
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' }), config)).toBe(false)
  })

  it('rejects unsafe Referer and forged forwarded host/protocol even with favorable fetch metadata', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    expect(canBootstrapDevOperatorSession(bootstrapRequest('http://localhost.evil.example:3100/', { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }), config)).toBe(false)
    expect(canBootstrapDevOperatorSession(bootstrapRequest(undefined, { referer: 'https://evil.example/', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }), config)).toBe(false)
  })

  it('provisions a fixed local-dev signed HttpOnly session without accepting browser identity', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession, provisionDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const request = bootstrapRequest(undefined, { referer: 'http://localhost:3100/' })
    const response = NextResponse.json({ ok: true })
    expect(canBootstrapDevOperatorSession(request, getRuntimeConfig())).toBe(true)
    provisionDevOperatorSession(response, request, getRuntimeConfig())
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_operator_session=local-dev\.[A-Za-z0-9_-]+/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//i)
    expect(cookie).toMatch(/Max-Age=3600/i)
    expect(cookie).not.toMatch(/browser|signature-from-input|token|secret/i)
  })

  it.each(['operator', 'production', 'disabled'])('does not provision a session for %s mode', async (mode) => {
    configure({ RUNNER_CONTROL_MODE: mode === 'production' ? 'dev' : mode, HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', NODE_ENV: mode === 'production' ? 'production' : 'test' })
    const { getRuntimeConfig, provisionDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const response = NextResponse.json({ ok: true })
    provisionDevOperatorSession(response, bootstrapRequest(undefined, { referer: 'http://localhost:3100/' }), getRuntimeConfig())
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('runtime defensive and browser-boundary edge cases', () => {
  function bootstrapRequest(url = 'http://localhost:3100/api/v0/runtime/charter-builder/capability', headers: Record<string, string> = {}) {
    return new NextRequest(url, { headers: { host: new URL(url).host, ...headers } })
  }

  it.each([
    ['', 'hangar_operator_session='],
    ['missing signature', 'hangar_operator_session=operator'],
    ['invalid identity', 'hangar_operator_session=bad%2Fidentity.signature'],
    ['invalid signature', 'hangar_operator_session=operator.not%2Asignature'],
    ['malformed encoding', 'hangar_operator_session=%ZZ'],
  ])('rejects %s session cookies without network access', async (_label, cookie) => {
    configure()
    const { getRuntimeConfig, hasValidOperatorSession } = await import('@/lib/runtime/charterBuilder')
    expect(hasValidOperatorSession(new NextRequest('http://localhost:3100/', { headers: { cookie } }), getRuntimeConfig())).toBe(false)
  })

  it('rejects an actual Host header containing path delimiters instead of trusting the URL host', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const request = new Request('http://localhost:3100/', { headers: { host: 'localhost:3100/evil', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' } })
    expect(canBootstrapDevOperatorSession(request, getRuntimeConfig())).toBe(false)
  })

  it('rejects malformed or cross-origin Referer before considering navigation metadata', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canRenderDevBootstrapNavigation, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    for (const referer of ['not a URL', 'https://evil.example/page']) {
      const request = bootstrapRequest(undefined, { referer, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' })
      expect(canRenderDevBootstrapNavigation(request, config)).toBe(false)
      expect(canBootstrapDevOperatorSession(request, config)).toBe(false)
    }
  })

  it.each([
    [{ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'document' }],
    [{ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'empty' }],
  ])('does not treat non-document fetch metadata as top-level navigation', async (headers) => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, canRenderDevBootstrapNavigation } = await import('@/lib/runtime/charterBuilder')
    expect(canRenderDevBootstrapNavigation(bootstrapRequest(undefined, headers), getRuntimeConfig())).toBe(false)
  })

  it('preserves a valid existing session when asked to provision development access', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
    const { getRuntimeConfig, provisionDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    const identity = 'operator'
    const signature = createHmac('sha256', SECRET).update(identity).digest('base64url')
    const request = bootstrapRequest(undefined, { referer: 'http://localhost:3100/', cookie: `hangar_operator_session=${identity}.${signature}` })
    const response = NextResponse.json({ ok: true })
    provisionDevOperatorSession(response, request, config)
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('marks a bootstrap session Secure when the actual request is HTTPS', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', HANGAR_PUBLIC_ORIGIN: 'https://localhost:3100' })
    const { getRuntimeConfig, provisionDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const request = bootstrapRequest('https://localhost:3100/api/v0/runtime/charter-builder/capability', { 'x-hangar-runtime-bootstrap': '1', referer: 'https://localhost:3100/' })
    const response = NextResponse.json({ ok: true })
    provisionDevOperatorSession(response, request, getRuntimeConfig())
    expect(response.headers.get('set-cookie')).toMatch(/Secure/i)
  })

  it('uses the request origin fallback when no public origin is configured for same-origin checks', async () => {
    const { sameOrigin } = await import('@/lib/runtime/charterBuilder')
    const config = { state: 'configured', mode: 'operator', runnerUrl: RUNNER, token: TOKEN, sessionSecret: SECRET, publicOrigin: null, timeoutMs: 1000, devOperatorBootstrap: false } as const
    expect(sameOrigin(new Request('http://localhost:3100/', { headers: { origin: 'http://localhost:3100' } }), config, true)).toBe(true)
    expect(sameOrigin(new Request('http://localhost:3100/'), config, true)).toBe(false)
  })

  it('rejects invalid UTF-8 task bodies before parsing JSON', async () => {
    const { readTask } = await import('@/lib/runtime/charterBuilder')
    const request = new Request('http://localhost:3100/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: new Uint8Array([0xff, 0xfe]) })
    expect(await readTask(request)).toBeNull()
  })

  it('uses the direct Request URL protocol for HTTP and HTTPS bootstrap authority', async () => {
    configure({ HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true', HANGAR_PUBLIC_ORIGIN: 'https://localhost:3100' })
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const config = getRuntimeConfig()
    const headers = { host: 'localhost:3100', 'x-hangar-runtime-bootstrap': '1', origin: 'https://localhost:3100', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }
    expect(canBootstrapDevOperatorSession(new Request('http://localhost:3100/', { headers }), config)).toBe(false)
    expect(canBootstrapDevOperatorSession(new Request('https://localhost:3100/', { headers }), config)).toBe(true)
    expect(canBootstrapDevOperatorSession({ url: 'malformed', headers: new Headers(headers) } as Request, config)).toBe(false)
  })

  it('requires the full canonical environment contract: 43-character token and 64-character secret', async () => {
    configure({ RUNNER_CONTROL_TOKEN: TOKEN, HANGAR_OPERATOR_SESSION_SECRET: 's'.repeat(64), HANGAR_PUBLIC_ORIGIN: 'http://localhost:3100' })
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(TOKEN).toHaveLength(43)
    expect(getRuntimeConfig()).toMatchObject({ state: 'configured', runnerUrl: RUNNER, token: TOKEN, publicOrigin: 'http://localhost:3100' })
    vi.resetModules()
    configure({ HANGAR_OPERATOR_SESSION_SECRET: 's'.repeat(63) })
    expect((await import('@/lib/runtime/charterBuilder')).getRuntimeConfig().state).toBe('unconfigured')
  })

  it.each([
    ['empty value', ''],
    ['comma-separated value', 'proxy-a, proxy-b'],
  ])('denies %s forwarded identity headers before valid-session capability probing', async (_label, value) => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    for (const name of ['x-forwarded-host', 'x-forwarded-proto', 'forwarded']) {
      const result = await getCharterBuilderCapability(new NextRequest('http://localhost:3100/', { headers: { cookie: `hangar_operator_session=${signedSession()}`, [name]: value } }))
      expect(result).toEqual({ available: false, state: 'unconfigured' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [{ runner_ready: true }, { available: true, state: 'available' }],
    [{ runner_ready: false }, { available: false, state: 'unavailable' }],
    [{ runner_ready: 'true' }, { available: false, state: 'unavailable' }],
    [{ runner_ready: true, secret: 'must not project' }, { available: true, state: 'available' }],
    [null, { available: false, state: 'unavailable' }],
    [['runner_ready'], { available: false, state: 'unavailable' }],
  ] as const)('uses the private capability probe DTO %j without applying the public request DTO', async (body, expected) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })))
    const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    expect(await getCharterBuilderCapability(request())).toEqual(expected)
  })

  it.each([
    [404, JSON.stringify({ error: 'not_found' }), 'application/json', true],
    [404, JSON.stringify({ error: 'other' }), 'application/json', false],
    [404, 'not json', 'text/plain', false],
  ] as const)('accepts only a strict not_found 404 probe response (%s)', async (status, body, contentType, available) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status, headers: { 'content-type': contentType } })))
    const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    expect((await getCharterBuilderCapability(request())).available).toBe(available)
  })
})

describe('shared forwarded-header consistency policy (new boundary contract)', () => {
  function configureDirectBootstrap() {
    configure({ HANGAR_PUBLIC_ORIGIN: 'http://localhost:4000', HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
  }

  function directRequest(extra: Record<string, string> = {}, url = 'http://localhost:4000/') {
    return rawHostRequest('localhost:4000', url, extra)
  }

  it('accepts exact x-forwarded host and protocol matching direct authority', async () => {
    configureDirectBootstrap()
    const { forwardedHeadersConsistent } = await import('@/lib/runtime/charterBuilder')
    expect(forwardedHeadersConsistent(directRequest({ 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' }))).toBe(true)
  })

  it('accepts one narrow forwarded host/proto pair matching direct authority', async () => {
    configureDirectBootstrap()
    const { forwardedHeadersConsistent } = await import('@/lib/runtime/charterBuilder')
    expect(forwardedHeadersConsistent(directRequest({ forwarded: 'host=localhost:4000;proto=http' }))).toBe(true)
  })

  it.each([
    ['forwarded host mismatch', { forwarded: 'host=evil.example:4000;proto=http' }],
    ['forwarded proto mismatch', { forwarded: 'host=localhost:4000;proto=https' }],
    ['x-forwarded host mismatch', { 'x-forwarded-host': 'evil.example:4000' }],
    ['x-forwarded proto mismatch', { 'x-forwarded-proto': 'https' }],
    ['x-forwarded host conflict', { 'x-forwarded-host': 'localhost:4000', forwarded: 'host=evil.example:4000;proto=http' }],
    ['x-forwarded proto conflict', { 'x-forwarded-proto': 'https', forwarded: 'host=localhost:4000;proto=http' }],
    ['empty forwarding value', { 'x-forwarded-proto': '' }],
    ['comma-separated forwarding value', { 'x-forwarded-host': 'localhost:4000, localhost:4000' }],
    ['duplicate forwarded parameter', { forwarded: 'host=localhost:4000;proto=http;proto=http' }],
    ['unsupported forwarded parameter', { forwarded: 'for=127.0.0.1;host=localhost:4000;proto=http' }],
    ['quoted forwarded parameter', { forwarded: 'host="localhost:4000";proto=http' }],
  ] as const)('rejects %s before any capability probe', async (_label, headers) => {
    configureDirectBootstrap()
    const { forwardedHeadersConsistent } = await import('@/lib/runtime/charterBuilder')
    expect(forwardedHeadersConsistent(directRequest(headers))).toBe(false)
  })

  it('derives a non-authorizing protocol signal from matching Server Component headers', async () => {
    configureDirectBootstrap()
    const { requestBoundaryFromHeaders } = await import('@/lib/runtime/charterBuilder')
    expect(requestBoundaryFromHeaders(new Headers({ host: 'localhost:4000', 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4000' }))).toEqual({ host: 'localhost:4000', protocol: 'http:' })
  })

  it.each([
    ['missing protocol signal', { host: 'localhost:4000' }],
    ['conflicting protocol signal', { host: 'localhost:4000', 'x-forwarded-proto': 'http', forwarded: 'host=localhost:4000;proto=https' }],
    ['unsafe direct host', { host: 'localhost.evil.example:4000', 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' }],
    ['empty protocol signal', { host: 'localhost:4000', 'x-forwarded-proto': '' }],
    ['missing direct host', { 'x-forwarded-proto': 'http' }],
    ['empty host label', { host: '.localhost:4000', 'x-forwarded-proto': 'http' }],
    ['invalid host character', { host: 'local_host:4000', 'x-forwarded-proto': 'http' }],
    ['invalid numeric IPv4 literal', { host: '999.1.1.1:4000', 'x-forwarded-proto': 'http' }],
    ['malformed bracketed host', { host: '[::1', 'x-forwarded-proto': 'http' }],
    ['out-of-range port', { host: 'localhost:65536', 'x-forwarded-proto': 'http' }],
  ] as const)('does not guess a Server Component boundary for %s', async (_label, values) => {
    configureDirectBootstrap()
    const { requestBoundaryFromHeaders } = await import('@/lib/runtime/charterBuilder')
    expect(requestBoundaryFromHeaders(new Headers(values))).toBeNull()
  })

  it('allows matching forwarded metadata only through explicit local bootstrap options', async () => {
    configureDirectBootstrap()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } })))
    const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    const options = { requireSession: false, allowExplicitDevBootstrap: true }
    expect(await getCharterBuilderCapability(directRequest({ 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' }), options)).toEqual({ available: true, state: 'available' })
  })

  it('accepts matching x-forwarded and Forwarded protocol sources together', async () => {
    configureDirectBootstrap()
    const { forwardedHeadersConsistent, requestBoundaryFromHeaders } = await import('@/lib/runtime/charterBuilder')
    const headers = new Headers({ host: 'localhost:4000', 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http', forwarded: 'host=localhost:4000;proto=http' })
    expect(forwardedHeadersConsistent({ url: 'http://localhost:4000/', headers } as Request)).toBe(true)
    expect(requestBoundaryFromHeaders(headers)).toEqual({ host: 'localhost:4000', protocol: 'http:' })
  })

  it('rejects a Forwarded header whose host is wrong at the Server Component boundary', async () => {
    configureDirectBootstrap()
    const { requestBoundaryFromHeaders } = await import('@/lib/runtime/charterBuilder')
    expect(requestBoundaryFromHeaders(new Headers({ host: 'localhost:4000', 'x-forwarded-proto': 'http', forwarded: 'host=evil.example:4000;proto=http' }))).toBeNull()
  })

  it('rejects a valid forwarded signal when its protocol differs from configured public origin', async () => {
    configureDirectBootstrap()
    process.env.HANGAR_PUBLIC_ORIGIN = 'https://localhost:4000'
    const { requestBoundaryFromHeaders } = await import('@/lib/runtime/charterBuilder')
    expect(requestBoundaryFromHeaders(new Headers({ host: 'localhost:4000', 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4000' }))).toBeNull()
  })

  it('fails closed when forwarded consistency has no configured public-origin authority', async () => {
    configureDirectBootstrap()
    delete process.env.HANGAR_PUBLIC_ORIGIN
    const { forwardedHeadersConsistent } = await import('@/lib/runtime/charterBuilder')
    expect(forwardedHeadersConsistent(directRequest({ 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' }))).toBe(false)
  })

  it('rejects missing direct authority or unsupported request protocol before parsing forwarding', async () => {
    configureDirectBootstrap()
    const { forwardedHeadersConsistent } = await import('@/lib/runtime/charterBuilder')
    expect(forwardedHeadersConsistent(rawHostRequest(null))).toBe(false)
    expect(forwardedHeadersConsistent({ url: 'ftp://localhost:4000/', headers: new Headers({ host: 'localhost:4000', 'x-forwarded-proto': 'http' }) } as Request)).toBe(false)
    expect(forwardedHeadersConsistent({ url: 'not a URL', headers: new Headers({ host: 'localhost:4000', 'x-forwarded-proto': 'http' }) } as Request)).toBe(false)
  })

  it('requires the explicit bootstrap option to be sessionless and eligible', async () => {
    configureDirectBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    const matching = directRequest({ 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' })
    expect(await getCharterBuilderCapability(matching, { allowExplicitDevBootstrap: true, requireSession: true })).toEqual({ available: false, state: 'unconfigured' })
    expect(await getCharterBuilderCapability(directRequest({ 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http', origin: 'https://evil.example' }), { allowExplicitDevBootstrap: true, requireSession: false })).toEqual({ available: false, state: 'unconfigured' })
    const ineligible = new Request('http://localhost:4000/', { headers: { host: 'localhost:4000' } })
    expect(await getCharterBuilderCapability(ineligible, { allowExplicitDevBootstrap: true, requireSession: false })).toEqual({ available: false, state: 'unconfigured' })
    expect(await getCharterBuilderCapability(undefined, {})).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails closed for a malformed configured public origin', async () => {
    configure({ HANGAR_PUBLIC_ORIGIN: 'not a URL' })
    const { getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(getRuntimeConfig().state).toBe('unconfigured')
  })

  it('rejects unsupported request protocols before local bootstrap eligibility', async () => {
    configureDirectBootstrap()
    const { canBootstrapDevOperatorSession, getRuntimeConfig } = await import('@/lib/runtime/charterBuilder')
    expect(canBootstrapDevOperatorSession(new Request('ftp://localhost:4000/', { headers: { host: 'localhost:4000', 'x-hangar-runtime-bootstrap': '1', origin: 'http://localhost:4000', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' } }), getRuntimeConfig())).toBe(false)
  })

  it('rejects a session check when the configured secret is absent', async () => {
    const { hasValidOperatorSession } = await import('@/lib/runtime/charterBuilder')
    expect(hasValidOperatorSession(new Request('http://localhost:4000/', { headers: { cookie: 'hangar_operator_session=operator.invalid' } }), { state: 'configured', mode: 'operator', runnerUrl: RUNNER, token: TOKEN, sessionSecret: null, publicOrigin: 'http://localhost:4000', timeoutMs: 1000, devOperatorBootstrap: false })).toBe(false)
  })
})

describe('strict direct Host boundary regression coverage', () => {
  function configureDirectBootstrap(publicOrigin = 'http://localhost:4000') {
    configure({ HANGAR_PUBLIC_ORIGIN: publicOrigin, HANGAR_DEV_OPERATOR_BOOTSTRAP: 'true' })
  }

  it('rejects a missing Host instead of falling back to the URL authority', async () => {
    configureDirectBootstrap()
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    expect(canBootstrapDevOperatorSession(rawHostRequest(null), getRuntimeConfig())).toBe(false)
  })

  it.each([
    ['userinfo', 'user@localhost:4000'],
    ['query', 'localhost:4000?debug=true'],
    ['fragment', 'localhost:4000#debug'],
    ['path', 'localhost:4000/private'],
    ['backslash', 'localhost:4000\\private'],
    ['space', 'localhost:4000 '],
    ['tab', 'localhost:4000\t'],
    ['control', 'localhost:4000\u0000'],
    ['multiple authorities', 'localhost:4000,evil.example:4000'],
    ['empty port', 'localhost:'],
    ['nonnumeric port', 'localhost:abc'],
    ['negative port', 'localhost:-1'],
    ['repeated port separator', 'localhost:4000:4010'],
    ['overlong port', 'localhost:123456'],
    ['out of range port', 'localhost:65536'],
    ['malformed IPv6 bracket', '[::1'],
    ['unbracketed IPv6', '::1'],
  ] as const)('rejects raw Host with %s syntax before URL normalization', async (_label, host) => {
    configureDirectBootstrap()
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    expect(canBootstrapDevOperatorSession(rawHostRequest(host), getRuntimeConfig())).toBe(false)
  })

  it.each(['localhost:4000', '127.0.0.1:4000', '[::1]:4000'])('accepts the exact loopback Host %s when it matches the request URL', async (host) => {
    const origin = host.startsWith('[') ? 'http://[::1]:4000' : `http://${host}`
    configureDirectBootstrap(origin)
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const url = `${origin}/`
    expect(canBootstrapDevOperatorSession(rawHostRequest(host, url, { origin, referer: `${origin}/` }), getRuntimeConfig())).toBe(true)
  })

  it.each([
    ['internal Host', '10.0.0.4:4000', 'http://10.0.0.4:4000/'],
    ['protocol mismatch', 'localhost:4000', 'https://localhost:4000/'],
    ['mismatched Origin', 'localhost:4000', 'http://localhost:4000/'],
  ] as const)('fails closed for %s without probing', async (_label, host, url) => {
    configureDirectBootstrap()
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    const extra = _label === 'mismatched Origin' ? { origin: 'https://evil.example' } : {}
    expect(canBootstrapDevOperatorSession(rawHostRequest(host, url, extra), getRuntimeConfig())).toBe(false)
  })

  it('accepts matching forwarded identity when the direct Host and browser proof match', async () => {
    configureDirectBootstrap()
    const { getRuntimeConfig, canBootstrapDevOperatorSession } = await import('@/lib/runtime/charterBuilder')
    expect(canBootstrapDevOperatorSession(rawHostRequest('localhost:4000', undefined, { 'x-forwarded-host': 'localhost:4000', 'x-forwarded-proto': 'http' }), getRuntimeConfig())).toBe(true)
  })

  it('keeps the exact localhost:4000 capability baseline green with an explicit Host', async () => {
    configureDirectBootstrap()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } })))
    const { getRuntimeConfig, canBootstrapDevOperatorSession, getCharterBuilderCapability } = await import('@/lib/runtime/charterBuilder')
    const direct = rawHostRequest('localhost:4000')
    const config = getRuntimeConfig()
    expect(canBootstrapDevOperatorSession(direct, config)).toBe(true)
    expect(await getCharterBuilderCapability(direct, { requireSession: false })).toEqual({ available: true, state: 'available' })
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
  })
})
