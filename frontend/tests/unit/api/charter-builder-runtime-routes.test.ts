import { createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RUNTIME_BOOTSTRAP_HEADER, RUNTIME_BOOTSTRAP_VALUE } from '@/lib/types/runtime'

const TOKEN = Buffer.alloc(32, 9).toString('base64url')
const SECRET = 's'.repeat(64)
const ORIGIN = 'http://localhost:3100'
const RUNNER = 'http://runner.test:4010'
const dto = { request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: true }
const RUNTIME_ENV_KEYS = ['RUNNER_CONTROL_MODE', 'CHARTER_BUILDER_RUNNER_URL', 'RUNNER_CONTROL_TOKEN', 'HANGAR_OPERATOR_SESSION_SECRET', 'HANGAR_PUBLIC_ORIGIN', 'HANGAR_RUNTIME_TIMEOUT_MS', 'HANGAR_DEV_OPERATOR_BOOTSTRAP', 'NODE_ENV'] as const
const originalRuntimeEnv = Object.fromEntries(RUNTIME_ENV_KEYS.map((key) => [key, process.env[key]])) as Record<(typeof RUNTIME_ENV_KEYS)[number], string | undefined>
function restoreRuntimeEnv() {
  for (const key of RUNTIME_ENV_KEYS) {
    const value = originalRuntimeEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

function session() {
  const value = 'operator'
  return `${value}.${createHmac('sha256', SECRET).update(value).digest('base64url')}`
}
function configure(enabled = true) {
  if (!enabled) {
    for (const key of ['RUNNER_CONTROL_MODE', 'CHARTER_BUILDER_RUNNER_URL', 'RUNNER_CONTROL_TOKEN', 'HANGAR_OPERATOR_SESSION_SECRET', 'HANGAR_PUBLIC_ORIGIN']) delete process.env[key]
    return
  }
  Object.assign(process.env, { RUNNER_CONTROL_MODE: 'dev', CHARTER_BUILDER_RUNNER_URL: RUNNER, RUNNER_CONTROL_TOKEN: TOKEN, HANGAR_OPERATOR_SESSION_SECRET: SECRET, HANGAR_PUBLIC_ORIGIN: ORIGIN, HANGAR_DEV_OPERATOR_BOOTSTRAP: 'false' })
}
function configureDevBootstrap() {
  configure()
  process.env.HANGAR_DEV_OPERATOR_BOOTSTRAP = 'true'
}
function bootstrapRequest(headers: Record<string, string> = {}) {
  return new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { host: 'localhost:3100', 'x-hangar-runtime-bootstrap': '1', ...headers } })
}
function headers(csrf = 'csrf-value', includeAuth = true, origin: string | null = ORIGIN, referer: string | null = null, sessionValue = session(), cookieCsrf = csrf) {
  const value: Record<string, string> = { host: 'localhost:3100', 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: `hangar_runtime_csrf=${cookieCsrf}${includeAuth ? `; hangar_operator_session=${sessionValue}` : ''}` }
  if (origin !== null) value.origin = origin
  if (referer !== null) value.referer = referer
  return value
}
function mockProbeAnd(...responses: Response[]) {
  vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => Promise.resolve(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))).mockImplementation(() => Promise.resolve(responses.shift() ?? new Response(JSON.stringify(dto), { status: 202, headers: { 'content-type': 'application/json' } }))))
}
function authenticatedCapabilityRequest() {
  return new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { host: 'localhost:3100', cookie: `hangar_operator_session=${session()}` } })
}
async function capability(request = new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { host: 'localhost:3100' } })) {
  const { GET } = await import('@/app/api/v0/runtime/charter-builder/capability/route')
  return GET(request)
}

function rawCapabilityRequest(host: string | null, url = 'http://localhost:4000/api/v0/runtime/charter-builder/capability', extra: Record<string, string> = {}): Request {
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
async function launch(body: unknown, options: { csrf?: string; auth?: boolean; origin?: string | null; referer?: string | null; sessionValue?: string; cookieCsrf?: string; key?: string; contentType?: string; extraHeaders?: Record<string, string> } = {}) {
  const { POST } = await import('@/app/api/v0/runtime/charter-builder/runs/route')
  const h = headers(options.csrf, options.auth, options.origin, options.referer, options.sessionValue, options.cookieCsrf)
  h[RUNTIME_BOOTSTRAP_HEADER] = RUNTIME_BOOTSTRAP_VALUE
  if (options.key !== undefined) h['idempotency-key'] = options.key
  if (options.contentType !== undefined) h['content-type'] = options.contentType
  Object.assign(h, options.extraHeaders)
  return POST(new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/runs`, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) }))
}
async function status(id: string, method: 'GET' | 'DELETE' = 'GET', options: { csrf?: string; auth?: boolean; origin?: string | null; referer?: string | null; sessionValue?: string; cookieCsrf?: string; bootstrap?: boolean; noCsrf?: boolean } = {}) {
  const mod = await import('@/app/api/v0/runtime/charter-builder/requests/[id]/route')
  const requestHeaders = headers(options.csrf, options.auth, options.origin, options.referer, options.sessionValue, options.cookieCsrf)
  if (options.bootstrap) {
    requestHeaders[RUNTIME_BOOTSTRAP_HEADER] = RUNTIME_BOOTSTRAP_VALUE
    requestHeaders.referer ??= `${ORIGIN}/`
    requestHeaders['sec-fetch-site'] = 'same-origin'
    requestHeaders['sec-fetch-mode'] = 'cors'
  }
  if (options.noCsrf) {
    delete requestHeaders.cookie
    delete requestHeaders['x-csrf-token']
  }
  const request = new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/requests/${encodeURIComponent(id)}`, { method, headers: requestHeaders })
  const handler = method === 'GET' ? mod.GET : mod.DELETE
  return handler(request, { params: Promise.resolve({ id }) })
}

beforeEach(() => {
  vi.resetModules(); vi.restoreAllMocks(); configure(false)
})

afterEach(() => restoreRuntimeEnv())
afterAll(() => restoreRuntimeEnv())

describe('charter-builder capability route', () => {
  it('returns only the safe capability object, no-store, and provisions a CSRF cookie', async () => {
    configure(); mockProbeAnd()
    const response = await capability(authenticatedCapabilityRequest())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('set-cookie')).toMatch(/hangar_runtime_csrf=/)
    expect(response.headers.get('set-cookie')).not.toMatch(/HttpOnly/i)
  })

  it('sets a Secure, browser-readable CSRF cookie for a non-local capability request', async () => {
    configure(); mockProbeAnd()
    const response = await capability(new NextRequest('https://hangar.example/api/v0/runtime/charter-builder/capability'))
    expect(response.status).toBe(200)
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_runtime_csrf=/)
    expect(cookie).toMatch(/Secure/i)
    expect(cookie).not.toMatch(/HttpOnly/i)
  })

  it('does not mark the CSRF cookie Secure when the direct Request URL is HTTP', async () => {
    configure(); mockProbeAnd()
    const response = await capability(new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`))
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_runtime_csrf=/)
    expect(cookie).not.toMatch(/Secure/i)
  })

  it('fails safely and still returns no-store CSRF capability metadata for a malformed direct Request URL', async () => {
    configure()
    const malformed = { url: 'not a URL', headers: new Headers() } as Request
    const response = await capability(malformed)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('set-cookie')).toMatch(/hangar_runtime_csrf=/)
  })

  it.each(['disabled', 'unconfigured', 'unavailable'] as const)('returns a safe %s capability response without diagnostics', async (state) => {
    if (state === 'disabled') configure(false)
    else if (state === 'unconfigured') configure(true), delete process.env.RUNNER_CONTROL_TOKEN
    else configure(), vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')))
    const response = await capability(authenticatedCapabilityRequest())
    const body = await response.json()
    expect(body).toEqual({ available: false, state })
    expect(JSON.stringify(body)).not.toMatch(/token|runner|secret|down/i)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_runtime_csrf=/)
    expect(cookie).toMatch(/Path=\//i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).not.toMatch(/HttpOnly/i)
  })
})

describe('charter-builder launch authentication and validation', () => {
  it.each([
    ['missing session', { auth: false }],
    ['invalid session', { auth: true, csrf: 'csrf-value' }],
    ['missing origin', { origin: null }],
    ['wrong origin', { origin: 'https://evil.example' }],
    ['missing csrf', { csrf: '' }],
    ['mismatched csrf', { csrf: 'wrong' }],
  ])('rejects %s before contacting the runner', async (_name, options) => {
    configure(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    const opts = { ...options }
    if (_name === 'invalid session') {
      const response = await launch({ task: 'build' }, { ...opts, sessionValue: 'operator.invalid' })
      expect(response.status).toBe(401); expect(fetch).not.toHaveBeenCalled(); return
    }
    if (_name === 'missing csrf') {
      const response = await launch({ task: 'build' }, { ...opts, csrf: '' }); expect(response.status).toBe(401); expect(fetch).not.toHaveBeenCalled(); return
    }
    const response = await launch({ task: 'build' }, _name === 'mismatched csrf' ? { ...opts, cookieCsrf: 'csrf-value' } : opts)
    expect([401, 403]).toContain(response.status); expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects disabled, unconfigured, and unavailable capability without forwarding the requested launch', async () => {
    configure(false); let fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await launch({ task: 'build' })).status).toBe(403); expect(fetch).not.toHaveBeenCalled()
    configure(); delete process.env.RUNNER_CONTROL_TOKEN; fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await launch({ task: 'build' })).status).toBe(403); expect(fetch).not.toHaveBeenCalled()
    configure(); fetch = vi.fn().mockResolvedValue(new Response('down', { status: 503 })); vi.stubGlobal('fetch', fetch)
    const unavailable = await launch({ task: 'build' }, { key: 'launch_1234' })
    expect(unavailable.status).toBe(503)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['wrong content type', { body: JSON.stringify({ task: 'build' }), contentType: 'text/plain' }],
    ['malformed JSON', { body: '{' }],
    ['null body', { body: null }],
    ['array body', { body: ['build'] }],
    ['unknown key', { body: { task: 'build', path: '/secret' } }],
    ['empty task', { body: { task: '  ' } }],
    ['NUL task', { body: { task: 'build\0secret' } }],
    ['non-string task', { body: { task: 42 } }],
  ] as const)('returns 400 for %s before capability probing, including during bootstrap-enabled development', async (_name, input) => {
    configureDevBootstrap(); vi.stubGlobal('fetch', vi.fn())
    const response = await launch(input.body, input)
    expect(response.status).toBe(400)
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it('accepts exactly 65536 UTF-8 bytes and rejects 65537 bytes', async () => {
    configure()
    mockProbeAnd(new Response(JSON.stringify(dto), { status: 202, headers: { 'content-type': 'application/json' } }))
    expect((await launch({ task: 'x'.repeat(65536) }, { key: 'launch_1234' })).status).toBe(202)
    configure(); mockProbeAnd()
    expect((await launch({ task: 'é'.repeat(32768) + 'x' }, { key: 'launch_1234' })).status).toBe(400)
  })

  it.each(['', 'short7', 'a'.repeat(129), '-abcdefg', '_abcdefg', 'bad key!', 'a/bcdefg'])('rejects unsafe or missing Idempotency-Key %j before capability probing, including during bootstrap-enabled development', async (key) => {
    configureDevBootstrap(); vi.stubGlobal('fetch', vi.fn())
    const response = await launch({ task: 'build' }, { key })
    expect(response.status).toBe(400); expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it.each([
    ['missing request_id', { charter: 'charter-builder', state: 'queued', runner_ready: true }],
    ['wrong charter', { request_id: 'request_1', charter: 'other', state: 'queued', runner_ready: true }],
    ['unknown state', { request_id: 'request_1', charter: 'charter-builder', state: 'finished', runner_ready: true }],
    ['missing readiness', { request_id: 'request_1', charter: 'charter-builder', state: 'queued' }],
    ['extra-only malformed object', { request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: 'yes' }],
  ] as const)('maps %s runner DTO to a safe contract error', async (_label, runnerBody) => {
    configure(); mockProbeAnd(new Response(JSON.stringify(runnerBody), { status: 202, headers: { 'content-type': 'application/json' } }))
    const response = await launch({ task: 'build' }, { key: 'launch_1234' })
    expect([502, 503]).toContain(response.status)
    expect(JSON.stringify(await response.json())).not.toMatch(/request_1|other|finished|yes/)
  })

  it('maps an operation network failure to unavailable without exposing the exception', async () => {
    configure()
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
      .mockRejectedValueOnce(new Error('private runner socket'))
    vi.stubGlobal('fetch', fetch)
    const response = await launch({ task: 'build' }, { key: 'launch_1234' })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'unavailable' })
    expect(JSON.stringify(response)).not.toMatch(/private runner socket|token|runner\.test/)
  })

  it('forwards exactly task, Idempotency-Key, and bearer and returns strict public DTO', async () => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ ...dto, task: 'leak', path: '/private', error: 'secret' }), { status: 202, headers: { 'content-type': 'application/json' } }))
    const response = await launch({ task: '  build a dashboard  ' }, { key: 'launch_1234' })
    expect(response.status).toBe(202)
    const publicBody = await response.json()
    expect(publicBody).toEqual(dto)
    const operation = vi.mocked(fetch).mock.calls[1]
    expect(operation[0]).toBe(`${RUNNER}/v1/charter-builder/runs`)
    expect(operation[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ task: '  build a dashboard  ' }), headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'launch_1234' } })
    expect(JSON.stringify(publicBody)).not.toMatch(/private|secret|leak/)
  })

  it('accepts a matching forwarded local-dev bootstrap launch and returns only the strict public DTO', async () => {
    configureDevBootstrap()
    mockProbeAnd(new Response(JSON.stringify({ ...dto, task: 'private', path: '/runner-only' }), { status: 202, headers: { 'content-type': 'application/json' } }))
    const response = await launch({ task: 'build' }, { key: 'launch_1234', extraHeaders: { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http' } })
    expect(response.status).toBe(202)
    expect(await response.json()).toEqual(dto)
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(globalThis.fetch).mock.calls[0][0]).toBe(`${RUNNER}/v1/charter-builder/requests/capability-probe`)
    expect(vi.mocked(globalThis.fetch).mock.calls[1][0]).toBe(`${RUNNER}/v1/charter-builder/runs`)
  })

  it('rejects matching forwarded metadata in operator mode before any capability probe', async () => {
    configure()
    process.env.RUNNER_CONTROL_MODE = 'operator'
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await launch({ task: 'build' }, { key: 'launch_1234', extraHeaders: { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http' } })
    expect(response.status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['mismatched forwarded host', { 'x-forwarded-host': 'evil.example:3100' }],
    ['unsafe comma-separated forwarded host', { 'x-forwarded-host': 'localhost:3100, localhost:3100' }],
    ['unsupported forwarded parameter', { forwarded: 'for=127.0.0.1;host=localhost:3100;proto=http' }],
  ] as const)('rejects %s in bootstrap-enabled development before any capability probe', async (_label, extraHeaders) => {
    configureDevBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await launch({ task: 'build' }, { key: 'launch_1234', extraHeaders })
    expect(response.status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects matching forwarded metadata when development bootstrap is disabled before any capability probe', async () => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await launch({ task: 'build' }, { key: 'launch_1234', extraHeaders: { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http' } })
    expect(response.status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('charter-builder status and cancellation routes', () => {
  it.each(['', 'a234567', 'a'.repeat(129), '-abcdefg', '_abcdefg', 'a/bcdefg', '../abcdef', 'a%2Fbcdefg', '%ZZabcdef'])('rejects unsafe request ID %j before network access', async (id) => {
    configure(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await status(id)).status).toBe(400); expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['A2345678', 'a'.repeat(128), 'capability-probe'])('accepts safe boundary request ID %s and constructs one encoded path segment', async (id) => {
    configure(); mockProbeAnd(new Response(JSON.stringify(dto), { status: 200, headers: { 'content-type': 'application/json' } }))
    const response = await status(id)
    expect(response.status).toBe(200)
    expect(vi.mocked(globalThis.fetch).mock.calls[1][0]).toBe(`${RUNNER}/v1/charter-builder/requests/${id}`)
  })

  it('maps malformed successful GET DTOs to a generic contract error', async () => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ request_id: 'request_1', charter: 'wrong', state: 'queued', runner_ready: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const response = await status('request_1')
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'request_failed' })
  })

  it('maps a GET operation network failure to unavailable', async () => {
    configure()
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
      .mockRejectedValueOnce(new Error('network'))
    vi.stubGlobal('fetch', fetch)
    const response = await status('request_1')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'unavailable' })
  })

  it('requires operator auth for GET, permits same-origin omitted headers, and projects runner DTO strictly', async () => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ ...dto, manifest: '/private', error: 'secret' }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const response = await status('request_1', 'GET', { origin: null })
    expect(response.status).toBe(200); expect(await response.json()).toEqual(dto)
    configure(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await status('request_1', 'GET', { auth: false })).status).toBe(401); expect(fetch).not.toHaveBeenCalled()
  })

  it('allows an eligible local-dev bootstrap status GET without an operator cookie', async () => {
    configureDevBootstrap()
    mockProbeAnd(new Response(JSON.stringify({ ...dto, state: 'running' }), { status: 200, headers: { 'content-type': 'application/json' } }))

    const response = await status('request_1', 'GET', { auth: false, bootstrap: true })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...dto, state: 'running' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(globalThis.fetch).mock.calls[1][0]).toBe(`${RUNNER}/v1/charter-builder/requests/request_1`)
  })

  it('allows an eligible local-dev bootstrap cancellation without an operator cookie when Origin and CSRF match exactly', async () => {
    configureDevBootstrap()
    mockProbeAnd(new Response(JSON.stringify({ ...dto, state: 'cancellation_requested' }), { status: 202, headers: { 'content-type': 'application/json' } }))

    const response = await status('request_1', 'DELETE', { auth: false, bootstrap: true, origin: ORIGIN, csrf: 'csrf-value', cookieCsrf: 'csrf-value' })

    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ ...dto, state: 'cancellation_requested' })
    expect(vi.mocked(globalThis.fetch).mock.calls[1][1]).toMatchObject({ method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } })
    expect(vi.mocked(globalThis.fetch).mock.calls[1][1]).not.toHaveProperty('body')
  })

  it('allows an eligible local-dev bootstrap status GET without operator or CSRF cookies and headers', async () => {
    configureDevBootstrap()
    mockProbeAnd(new Response(JSON.stringify({ ...dto, state: 'running' }), { status: 200, headers: { 'content-type': 'application/json' } }))

    const response = await status('request_1', 'GET', { auth: false, bootstrap: true, noCsrf: true })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...dto, state: 'running' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(2)
  })

  it('maps malformed successful DELETE DTOs to a generic contract error', async () => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: 'yes' }), { status: 202, headers: { 'content-type': 'application/json' } }))
    const response = await status('request_1', 'DELETE')
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'request_failed' })
  })

  it('rejects cross-origin GET only when a supplied Origin/Referer is wrong', async () => {
    configure(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await status('request_1', 'GET', { origin: 'https://evil.example' })).status).toBe(403)
    expect((await status('request_1', 'GET', { origin: null, referer: 'https://evil.example/page' })).status).toBe(403)
    expect((await status('request_1', 'GET', { origin: ORIGIN, referer: 'https://evil.example/page' })).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('requires exact origin and CSRF for DELETE, forwards no body, and returns cancellation status', async () => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ ...dto, state: 'cancellation_requested' }), { status: 202, headers: { 'content-type': 'application/json' } }))
    const response = await status('request_1', 'DELETE')
    expect(response.status).toBe(202)
    const call = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(call[1]).toMatchObject({ method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } })
    expect(call[1]).not.toHaveProperty('body')
    expect((await response.json()).state).toBe('cancellation_requested')
    configure(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await status('request_1', 'DELETE', { csrf: 'wrong', cookieCsrf: 'csrf-value' })).status).toBe(401); expect(fetch).not.toHaveBeenCalled()
  })

  it.each([401, 403, 404, 409, 500, 502, 503])('maps runner status %s without leaking runner body', async (statusCode) => {
    configure(); mockProbeAnd(new Response(JSON.stringify({ error: 'private token/path detail' }), { status: statusCode, headers: { 'content-type': 'application/json' } }))
    const response = await status('request_1')
    expect([401, 403, 404, 409, 502, 503]).toContain(response.status)
    expect(JSON.stringify(await response.json())).not.toMatch(/private|token|path detail/)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('does not forward GET or DELETE when the fixed capability probe is unavailable', async () => {
    configure(); const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'down' }), { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    expect((await status('request_1')).status).toBe(503)
    expect((await status('request_1', 'DELETE')).status).toBe(503)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls.every(([url]) => String(url).endsWith('/capability-probe'))).toBe(true)
  })

  it('never contacts a runner for disabled configuration on GET or DELETE', async () => {
    configure(false); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await status('request_1')).status).toBe(403)
    expect((await status('request_1', 'DELETE')).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('capability authentication and local bootstrap boundary', () => {
  it('does not probe for an anonymous operator request', async () => {
    configure()
    process.env.RUNNER_CONTROL_MODE = 'operator'
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(bootstrapRequest({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('does not probe for dev when bootstrap is disabled', async () => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(bootstrapRequest({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('probes and provisions a session only for an eligible browser-like dev bootstrap', async () => {
    configureDevBootstrap()
    mockProbeAnd()
    const response = await capability(bootstrapRequest({ referer: `${ORIGIN}/`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1)
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_operator_session=local-dev\./)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//i)
    expect(cookie).toMatch(/Max-Age=3600/i)
    expect(cookie).not.toMatch(/RUNNER_CONTROL_TOKEN|HANGAR_OPERATOR_SESSION_SECRET|token|secret/i)
  })

  it('accepts missing Origin with exact Referer or same-origin fetch metadata', async () => {
    configureDevBootstrap()
    mockProbeAnd()
    const byReferer = await capability(bootstrapRequest({ referer: `${ORIGIN}/` }))
    expect((await byReferer.json()).available).toBe(true)
    configureDevBootstrap(); mockProbeAnd()
    const byFetchMetadata = await capability(bootstrapRequest({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect((await byFetchMetadata.json()).available).toBe(true)
  })

  it.each([
    ['missing browser proof', {}],
    ['unsafe Referer', { referer: 'https://evil.example/page', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }],
    ['mismatched Origin', { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }],
  ])('rejects %s without probing or setting bootstrap cookie', async (_label, requestHeaders) => {
    configureDevBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(bootstrapRequest(requestHeaders))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('rejects a forged forwarded localhost identity when actual Host is unsafe', async () => {
    configureDevBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(new NextRequest('http://localhost.evil.example:3100/api/v0/runtime/charter-builder/capability', { headers: { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' } }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('never gives operator mode a development bootstrap cookie', async () => {
    configureDevBootstrap()
    process.env.RUNNER_CONTROL_MODE = 'operator'
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(bootstrapRequest({ referer: `${ORIGIN}/`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('preserves safe DTO and no-store response behavior on bootstrap', async () => {
    configureDevBootstrap(); mockProbeAnd(new Response(JSON.stringify({ request_id: 'capability-probe', charter: 'charter-builder', state: 'running', runner_ready: true, token: TOKEN, path: '/private' }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const response = await capability(bootstrapRequest({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(JSON.stringify(response)).not.toMatch(/runner\.test|token|secret|private|local-dev/)
  })

  it.each([
    ['x-forwarded-host', ''],
    ['x-forwarded-proto', 'edge-a, edge-b'],
    ['forwarded', 'for=127.0.0.1'],
  ])('rejects %s before a valid session can probe or receive a session cookie', async (name, value) => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { cookie: `hangar_operator_session=${session()}`, [name]: value } }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).toMatch(/hangar_runtime_csrf=/)
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it.each([
    [{ runner_ready: true }, { available: true, state: 'available' }],
    [{ runner_ready: false }, { available: false, state: 'unavailable' }],
    [{ runner_ready: true, extra: 'private' }, { available: true, state: 'available' }],
    [{ runner_ready: 'yes' }, { available: false, state: 'unavailable' }],
  ] as const)('uses only the private runner readiness shape %j', async (body, expected) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })))
    const response = await capability(authenticatedCapabilityRequest())
    expect(await response.json()).toEqual(expected)
  })

  it.each([
    [404, { error: 'not_found' }, true],
    [404, { error: 'wrong' }, false],
    [404, 'not json', false],
  ] as const)('keeps only valid HTTP 404 not_found probe semantics (%s)', async (statusCode, body, available) => {
    configure()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: statusCode, headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' } })))
    const response = await capability(authenticatedCapabilityRequest())
    expect((await response.json()).available).toBe(available)
  })

  it('sets a browser-readable CSRF cookie for failed bootstrap without issuing an operator session', async () => {
    configureDevBootstrap()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ runner_ready: false }), { status: 200, headers: { 'content-type': 'application/json' } })))
    const response = await capability(bootstrapRequest({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: false, state: 'unavailable' })
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/hangar_runtime_csrf=/)
    expect(cookie).not.toMatch(/hangar_operator_session=/)
    expect(cookie).not.toMatch(/RUNNER_CONTROL_TOKEN|HANGAR_OPERATOR_SESSION_SECRET|runner\.test/i)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('allows a launch after browser-like bootstrap using the signed cookie, while no-cookie launch remains unauthorized', async () => {
    configureDevBootstrap()
    mockProbeAnd(new Response(JSON.stringify({ request_id: 'capability-probe', charter: 'charter-builder', state: 'running', runner_ready: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const capabilityResponse = await capability(bootstrapRequest({ referer: `${ORIGIN}/`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    const setCookie = capabilityResponse.headers.get('set-cookie') ?? ''
    const operatorCookie = setCookie.match(/hangar_operator_session=([^;]+)/)?.[1]
    const csrfCookie = setCookie.match(/hangar_runtime_csrf=([^;]+)/)?.[1]
    expect(operatorCookie).toBeTruthy()
    expect(csrfCookie).toBeTruthy()

    mockProbeAnd(new Response(JSON.stringify(dto), { status: 202, headers: { 'content-type': 'application/json' } }))
    const launchResponse = await launch({ task: 'build' }, { sessionValue: decodeURIComponent(operatorCookie ?? ''), csrf: csrfCookie, cookieCsrf: csrfCookie, key: 'launch_1234' })
    expect(launchResponse.status).toBe(202)

    configureDevBootstrap(); const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    expect((await launch({ task: 'build' }, { auth: false, key: 'launch_1234' })).status).toBe(401)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('strict direct Host capability route boundary regression coverage', () => {
  function configureDirectBootstrap() {
    configureDevBootstrap()
    process.env.HANGAR_PUBLIC_ORIGIN = 'http://localhost:4000'
  }

  it('returns an unconfigured safe response and does not probe when Host is missing', async () => {
    configureDirectBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(rawCapabilityRequest(null))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['userinfo', 'user@localhost:4000'],
    ['query', 'localhost:4000?debug=true'],
    ['fragment', 'localhost:4000#debug'],
    ['path', 'localhost:4000/private'],
    ['backslash', 'localhost:4000\\private'],
    ['whitespace', 'localhost:4000 '],
    ['malformed authority', 'localhost:4000:4010'],
  ] as const)('rejects %s Host with no runner probe', async (_label, host) => {
    configureDirectBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(rawCapabilityRequest(host))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps the exact localhost:4000 direct capability request green and explicitly sends Host', async () => {
    configureDirectBootstrap()
    mockProbeAnd()
    const response = await capability(rawCapabilityRequest('localhost:4000'))
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['internal Host', '10.1.2.3:4000', 'http://10.1.2.3:4000/'],
    ['protocol mismatch', 'localhost:4000', 'https://localhost:4000/'],
    ['origin mismatch', 'localhost:4000', 'http://localhost:4000/', { origin: 'https://evil.example' }],
  ] as const)('fails closed for %s without probing', async (_label, host, url, extra = {}) => {
    configureDirectBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(rawCapabilityRequest(host, `${url}/api/v0/runtime/charter-builder/capability`, extra))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('Next Docker boundary forwarded-header contract (new cases)', () => {
  it('probes successfully for exact direct Host, Origin, marker, and matching forwarded host/proto', async () => {
    configureDevBootstrap()
    mockProbeAnd()
    const response = await capability(bootstrapRequest({ origin: ORIGIN, referer: `${ORIGIN}/`, 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1)
  })

  it('probes successfully when the narrow Forwarded host/proto pair is the only forwarding metadata', async () => {
    configureDevBootstrap()
    mockProbeAnd()
    const response = await capability(bootstrapRequest({ origin: ORIGIN, forwarded: 'host=localhost:3100;proto=http', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }))
    expect(await response.json()).toEqual({ available: true, state: 'available' })
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1)
  })

  it('uses the direct Request.url protocol rather than a matching-looking forwarded protocol', async () => {
    configureDevBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(new NextRequest('https://localhost:3100/api/v0/runtime/charter-builder/capability', { headers: { host: 'localhost:3100', origin: ORIGIN, 'x-hangar-runtime-bootstrap': '1', 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' } }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['forwarded host mismatch', { 'x-forwarded-host': 'evil.example:3100' }],
    ['forwarded proto mismatch', { 'x-forwarded-proto': 'https' }],
    ['forwarded host/proto conflict', { 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', forwarded: 'host=evil.example:3100;proto=https' }],
    ['empty forwarded value', { 'x-forwarded-proto': '' }],
    ['comma-separated forwarded value', { 'x-forwarded-host': 'localhost:3100, localhost:3100' }],
    ['duplicate forwarded parameter', { forwarded: 'host=localhost:3100;proto=http;proto=http' }],
    ['unsupported forwarded parameter', { forwarded: 'for=127.0.0.1;host=localhost:3100;proto=http' }],
  ] as const)('does not probe for %s', async (_label, extra) => {
    configureDevBootstrap()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(bootstrapRequest({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', ...extra }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('rejects matching forwarding metadata for bootstrap-disabled dev even with a valid signed session', async () => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { host: 'localhost:3100', cookie: `hangar_operator_session=${session()}`, 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http' } }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })

  it('keeps operator mode strict even when forwarding values exactly match', async () => {
    configure()
    process.env.RUNNER_CONTROL_MODE = 'operator'
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await capability(new NextRequest(`${ORIGIN}/api/v0/runtime/charter-builder/capability`, { headers: { host: 'localhost:3100', cookie: `hangar_operator_session=${session()}`, 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http' } }))
    expect(await response.json()).toEqual({ available: false, state: 'unconfigured' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).not.toMatch(/hangar_operator_session=/)
  })
})
