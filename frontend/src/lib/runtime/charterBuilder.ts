import 'server-only'

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import type { CharterBuilderRequest, RuntimeCapability } from '@/lib/types/runtime'

const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/
const TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/
const ENABLED_MODES = new Set(['dev', 'operator'])
const REQUEST_STATES = new Set(['queued', 'running', 'succeeded', 'failed', 'killed', 'cancellation_requested'])
const DEFAULT_TIMEOUT = 1000

type RuntimeConfigState = 'disabled' | 'unconfigured' | 'configured'
export interface RuntimeConfig {
  state: RuntimeConfigState
  mode: string
  runnerUrl: string | null
  token: string | null
  sessionSecret: string | null
  publicOrigin: string | null
  timeoutMs: number
}

interface CapabilityOptions { requireSession?: boolean }

function env(name: string): string | undefined {
  const value = process.env[name]
  return value && value.length > 0 ? value : undefined
}

function canonicalToken(value: string | undefined): string | null {
  if (!value || !TOKEN_PATTERN.test(value) || value.includes('=')) return null
  try {
    const bytes = Buffer.from(value, 'base64url')
    if (bytes.length < 32 || bytes.toString('base64url') !== value) return null
  } catch {
    return null
  }
  return value
}

function runnerUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const parsed = new URL(value)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) return null
    return parsed.toString().replace(/\/$/, '')
  } catch {
    return null
  }
}

function boundedTimeout(value: string | undefined): number {
  const parsed = value === undefined ? DEFAULT_TIMEOUT : Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_TIMEOUT
  return Math.min(3000, Math.max(250, Math.trunc(parsed)))
}

export function getRuntimeConfig(): RuntimeConfig {
  const mode = env('RUNNER_CONTROL_MODE') ?? 'disabled'
  if (!ENABLED_MODES.has(mode)) return { state: 'disabled', mode, runnerUrl: null, token: null, sessionSecret: null, publicOrigin: null, timeoutMs: boundedTimeout(env('HANGAR_RUNTIME_TIMEOUT_MS')) }
  const url = runnerUrl(env('CHARTER_BUILDER_RUNNER_URL'))
  const token = canonicalToken(env('RUNNER_CONTROL_TOKEN'))
  const secret = env('HANGAR_OPERATOR_SESSION_SECRET') ?? null
  const rawOrigin = env('HANGAR_PUBLIC_ORIGIN')
  let origin = rawOrigin ?? null
  if (mode === 'operator' && origin === null) return { state: 'unconfigured', mode, runnerUrl: url, token, sessionSecret: secret, publicOrigin: origin, timeoutMs: boundedTimeout(env('HANGAR_RUNTIME_TIMEOUT_MS')) }
  if (origin !== null) {
    try {
      const parsed = new URL(origin)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) origin = null
      else origin = parsed.origin
    } catch { origin = null }
  }
  if (!url || !token || !secret || (mode === 'operator' && !origin) || (rawOrigin !== undefined && !origin)) return { state: 'unconfigured', mode, runnerUrl: url, token, sessionSecret: secret, publicOrigin: origin, timeoutMs: boundedTimeout(env('HANGAR_RUNTIME_TIMEOUT_MS')) }
  return { state: 'configured', mode, runnerUrl: url, token, sessionSecret: secret, publicOrigin: origin, timeoutMs: boundedTimeout(env('HANGAR_RUNTIME_TIMEOUT_MS')) }
}

function cookieValue(request: Request | undefined, name: string): string | null {
  const header = request?.headers.get('cookie')
  if (!header) return null
  for (const item of header.split(';')) {
    const index = item.indexOf('=')
    if (index > 0 && item.slice(0, index).trim() === name) {
      try { return decodeURIComponent(item.slice(index + 1).trim()) } catch { return null }
    }
  }
  return null
}

export function hasValidOperatorSession(request: Request, config = getRuntimeConfig()): boolean {
  if (!config.sessionSecret) return false
  const value = cookieValue(request, 'hangar_operator_session')
  if (!value) return false
  const separator = value.lastIndexOf('.')
  if (separator <= 0 || separator === value.length - 1) return false
  const identity = value.slice(0, separator)
  const signature = value.slice(separator + 1)
  if (!/^[A-Za-z0-9._~-]+$/.test(identity) || !/^[A-Za-z0-9_-]+$/.test(signature)) return false
  const expected = createHmac('sha256', config.sessionSecret).update(identity).digest('base64url')
  const actualBytes = Buffer.from(signature, 'base64url')
  const expectedBytes = Buffer.from(expected, 'base64url')
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes)
}

export function isSafeCharterBuilderRequestId(value: string): boolean { return REQUEST_ID_PATTERN.test(value) }
export function isSafeIdempotencyKey(value: string): boolean { return REQUEST_ID_PATTERN.test(value) }

export function requestIdUrl(config: RuntimeConfig, id: string): string | null {
  if (config.runnerUrl === null || !isSafeCharterBuilderRequestId(id)) return null
  try {
    const decoded = decodeURIComponent(id)
    if (decoded !== id || decoded.includes('/') || decoded.includes('\\') || decoded.includes('..') || !isSafeCharterBuilderRequestId(decoded)) return null
    return `${config.runnerUrl}/v1/charter-builder/requests/${encodeURIComponent(decoded)}`
  } catch { return null }
}

function safeObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

export function projectCharterBuilderRequest(value: unknown): CharterBuilderRequest | null {
  const record = safeObject(value)
  if (!record || typeof record.request_id !== 'string' || !isSafeCharterBuilderRequestId(record.request_id) || record.charter !== 'charter-builder' || typeof record.state !== 'string' || !REQUEST_STATES.has(record.state) || typeof record.runner_ready !== 'boolean') return null
  return { request_id: record.request_id, charter: 'charter-builder', state: record.state as CharterBuilderRequest['state'], runner_ready: record.runner_ready }
}

async function jsonBody(response: Response): Promise<unknown | null> {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) return null
  try { return await response.json() as unknown } catch { return null }
}

async function probe(config: RuntimeConfig): Promise<boolean> {
  if (config.runnerUrl === null || config.token === null) return false
  const url = `${config.runnerUrl}/v1/charter-builder/requests/capability-probe`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const response = await fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${config.token}` }, signal: controller.signal })
    const body = await jsonBody(response)
    if (response.status === 404) return safeObject(body)?.error === 'not_found'
    if (response.status !== 200) return false
    const dto = projectCharterBuilderRequest(body)
    return dto?.request_id === 'capability-probe' && dto.runner_ready === true
  } catch { return false } finally { clearTimeout(timer) }
}

export async function getCharterBuilderCapability(request?: Request, options: CapabilityOptions = {}): Promise<RuntimeCapability> {
  const config = getRuntimeConfig()
  if (config.state === 'disabled') return { available: false, state: 'disabled' }
  if (config.state !== 'configured') return { available: false, state: 'unconfigured' }
  if (options.requireSession !== false && (!request || !hasValidOperatorSession(request, config))) return { available: false, state: 'unconfigured' }
  const available = await probe(config)
  return available ? { available: true, state: 'available' } : { available: false, state: 'unavailable' }
}

export function csrfCookie(request: Request): string | null { return cookieValue(request, 'hangar_runtime_csrf') }
export function randomCsrfToken(): string { return randomBytes(32).toString('base64url') }

export function sameOrigin(request: Request, config: RuntimeConfig, requireOrigin: boolean): boolean {
  const originHeader = request.headers.get('origin')
  const refererHeader = request.headers.get('referer')
  const expected = config.publicOrigin ?? new URL(request.url).origin
  if (requireOrigin && !originHeader) return false
  if (originHeader && originHeader !== expected) return false
  if (refererHeader) {
    try { if (new URL(refererHeader).origin !== expected) return false } catch { return false }
  }
  return true
}

export function csrfValid(request: Request): boolean {
  const cookie = csrfCookie(request)
  const header = request.headers.get('x-csrf-token')
  return Boolean(cookie && header && cookie === header)
}

export async function readTask(request: Request): Promise<{ task: string } | null> {
  const type = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (!type.includes('application/json')) return null
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await request.arrayBuffer()) } catch { return null }
  let value: unknown
  try { value = JSON.parse(text) as unknown } catch { return null }
  const record = safeObject(value)
  if (!record || Object.keys(record).length !== 1 || !Object.prototype.hasOwnProperty.call(record, 'task') || typeof record.task !== 'string' || !record.task.trim() || record.task.includes('\0') || new TextEncoder().encode(record.task).byteLength > 65536) return null
  return { task: record.task }
}

export function safeError(status: number): Response { return Response.json({ error: status === 503 ? 'unavailable' : 'request_failed' }, { status, headers: { 'Cache-Control': 'no-store' } }) }
export function mapRunnerStatus(status: number): number {
  if ([401, 403, 404, 409].includes(status)) return status
  if (status >= 500) return 503
  return 502
}

export async function runnerRequest(config: RuntimeConfig, url: string, init: RequestInit): Promise<{ response: Response; body: unknown | null }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    return { response, body: await jsonBody(response) }
  } finally { clearTimeout(timer) }
}

export function authorization(config: RuntimeConfig): string { return `Bearer ${config.token ?? ''}` }

export function requestUrlFromParams(config: RuntimeConfig, id: string): string | null { return requestIdUrl(config, id) }

export function asNextRequest(request: Request): NextRequest { return request as NextRequest }
