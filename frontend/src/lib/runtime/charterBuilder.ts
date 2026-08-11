import 'server-only'

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import type { NextRequest, NextResponse } from 'next/server'
import { RUNTIME_BOOTSTRAP_HEADER, RUNTIME_BOOTSTRAP_VALUE, type CharterBuilderRequest, type RuntimeCapability } from '@/lib/types/runtime'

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
  devOperatorBootstrap: boolean
}

export type RequestProtocol = 'http:' | 'https:'

export interface RequestBoundary {
  host: string
  protocol: RequestProtocol
}

export interface CapabilityOptions {
  requireSession?: boolean
  allowExplicitDevBootstrap?: boolean
}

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

function baseConfig(state: RuntimeConfigState, mode: string, runnerUrlValue: string | null, token: string | null, sessionSecret: string | null, publicOrigin: string | null, timeoutMs: number, devOperatorBootstrap: boolean): RuntimeConfig {
  return { state, mode, runnerUrl: runnerUrlValue, token, sessionSecret, publicOrigin, timeoutMs, devOperatorBootstrap }
}

function loopbackHostname(value: string): boolean {
  const hostname = value.toLowerCase().replace(/^\[|\]$/g, '')
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

export function getRuntimeConfig(): RuntimeConfig {
  const mode = env('RUNNER_CONTROL_MODE') ?? 'disabled'
  const timeoutMs = boundedTimeout(env('HANGAR_RUNTIME_TIMEOUT_MS'))
  const requestedBootstrap = env('HANGAR_DEV_OPERATOR_BOOTSTRAP') === 'true'
  const devOperatorBootstrap = mode === 'dev' && requestedBootstrap && process.env.NODE_ENV !== 'production'
  if (!ENABLED_MODES.has(mode) || (mode === 'dev' && process.env.NODE_ENV === 'production')) return baseConfig('disabled', mode, null, null, null, null, timeoutMs, false)
  const url = runnerUrl(env('CHARTER_BUILDER_RUNNER_URL'))
  const token = canonicalToken(env('RUNNER_CONTROL_TOKEN'))
  const rawSecret = env('HANGAR_OPERATOR_SESSION_SECRET')
  const secret = rawSecret && rawSecret.length === 64 ? rawSecret : null
  const rawOrigin = env('HANGAR_PUBLIC_ORIGIN')
  let origin = rawOrigin ?? null
  if (origin !== null) {
    try {
      const parsed = new URL(origin)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) origin = null
      else if (devOperatorBootstrap && !loopbackHostname(parsed.hostname)) origin = null
      else origin = parsed.origin
    } catch { origin = null }
  }
  const invalid = !url || !token || !secret || (mode === 'operator' && !origin) || (rawOrigin !== undefined && !origin) || (devOperatorBootstrap && !origin)
  return baseConfig(invalid ? 'unconfigured' : 'configured', mode, url, token, secret, origin, timeoutMs, devOperatorBootstrap && !invalid)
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

export function hasForwardedIdentityHeaders(request: Request): boolean {
  return ['x-forwarded-host', 'x-forwarded-proto', 'forwarded'].some((name) => request.headers.has(name))
}

function validHostPort(value: string): boolean {
  if (!/^\d{1,5}$/.test(value)) return false
  return Number(value) <= 65535
}

function validHostName(value: string): boolean {
  if (!value || value.length > 253) return false
  const labels = value.split('.')
  if (labels.some((label) => label.length === 0 || label.length > 63 || !/^[A-Za-z0-9-]+$/.test(label) || label.startsWith('-') || label.endsWith('-'))) return false
  // A dotted, all-numeric hostname is an IPv4 literal, not a DNS name. Do
  // not let URL parsing reinterpret malformed values such as 999.1.1.1.
  if (labels.length > 1 && labels.every((label) => /^\d+$/.test(label)) && isIP(value) !== 4) return false
  return true
}

/**
 * Validate the raw HTTP Host authority before handing it to URL. URL parsing
 * intentionally normalizes several ambiguous authorities (userinfo, empty or
 * malformed ports, whitespace), which is unsafe for the request boundary.
 */
function strictHost(value: string | null): string | null {
  if (!value || value.length > 255 || /[^\x21-\x7e]/.test(value) || /[\\/?#@,]/.test(value)) return null

  let hostname: string
  let port: string | null = null
  if (value.startsWith('[')) {
    const close = value.indexOf(']')
    if (close < 2 || isIP(value.slice(1, close)) !== 6) return null
    hostname = value.slice(1, close)
    const suffix = value.slice(close + 1)
    if (suffix) {
      if (!suffix.startsWith(':') || !validHostPort(suffix.slice(1))) return null
      port = suffix.slice(1)
    }
  } else {
    if (value.includes('[') || value.includes(']')) return null
    const separator = value.indexOf(':')
    if (separator >= 0) {
      if (value.indexOf(':', separator + 1) >= 0) return null
      hostname = value.slice(0, separator)
      port = value.slice(separator + 1)
      if (!validHostPort(port)) return null
    } else {
      hostname = value
    }
    if (!validHostName(hostname)) return null
  }

  return port === null ? value : `${value.slice(0, value.lastIndexOf(':'))}:${port}`
}

function canonicalAuthority(value: string): string | null {
  const validated = strictHost(value)
  if (!validated) return null
  try {
    return new URL(`http://${validated}/`).host.toLowerCase()
  } catch {
    return null
  }
}

type ForwardedValues = { host: string; proto: RequestProtocol }

function exactForwardedProtocol(value: string | null): RequestProtocol | null {
  if (value === 'http') return 'http:'
  if (value === 'https') return 'https:'
  return null
}

function parseForwarded(value: string | null): ForwardedValues | null {
  if (value === null || value.length === 0 || value.includes(',') || /[\s\x00-\x1f\x7f]/.test(value)) return null
  const parameters = value.split(';')
  if (parameters.length !== 2 || parameters.some((parameter) => !parameter || !parameter.includes('='))) return null
  const result: { host?: string; proto?: RequestProtocol } = {}
  for (const parameter of parameters) {
    const separator = parameter.indexOf('=')
    if (separator <= 0 || separator !== parameter.lastIndexOf('=')) return null
    const name = parameter.slice(0, separator)
    const rawValue = parameter.slice(separator + 1)
    if (name === 'host') {
      if (result.host !== undefined || !rawValue || rawValue.includes('"')) return null
      const host = canonicalAuthority(rawValue)
      if (!host) return null
      result.host = host
    } else if (name === 'proto') {
      if (result.proto !== undefined || !rawValue || rawValue.includes('"')) return null
      const proto = exactForwardedProtocol(rawValue)
      if (!proto) return null
      result.proto = proto
    } else return null
  }
  return result.host !== undefined && result.proto !== undefined ? { host: result.host, proto: result.proto } : null
}

function requestProtocol(request: Request): RequestProtocol | null {
  try {
    const protocol = new URL(request.url).protocol
    return protocol === 'http:' || protocol === 'https:' ? protocol : null
  } catch {
    return null
  }
}

function publicOriginAuthority(config: RuntimeConfig, protocol: RequestProtocol): string | null {
  if (!config.publicOrigin) return null
  try {
    const origin = new URL(config.publicOrigin)
    if (origin.protocol !== protocol) return null
    return canonicalAuthority(origin.host)
  } catch {
    return null
  }
}

function forwardingValues(headersValue: { get(name: string): string | null }): { xHost: string | null; xProto: RequestProtocol | null; forwarded: ForwardedValues | null; present: boolean } | null {
  const has = (name: string): boolean => headersValue.get(name) !== null
  const xHostRaw = headersValue.get('x-forwarded-host')
  const xProtoRaw = headersValue.get('x-forwarded-proto')
  const forwardedRaw = headersValue.get('forwarded')
  const present = has('x-forwarded-host') || has('x-forwarded-proto') || has('forwarded')
  if (!present) return { xHost: null, xProto: null, forwarded: null, present: false }
  const xHost = xHostRaw === null || xHostRaw.length === 0 || xHostRaw.includes(',') ? null : canonicalAuthority(xHostRaw)
  const xProto = xProtoRaw === null ? null : exactForwardedProtocol(xProtoRaw)
  if (xHostRaw !== null && !xHost) return null
  if (xProtoRaw !== null && !xProto) return null
  const forwarded = forwardedRaw === null ? null : parseForwarded(forwardedRaw)
  if (forwardedRaw !== null && !forwarded) return null
  return { xHost, xProto, forwarded, present: true }
}

export function forwardedHeadersConsistent(request: Request): boolean {
  const directHost = canonicalAuthority(request.headers.get('host') ?? '')
  const protocol = requestProtocol(request)
  if (!directHost || !protocol) return false
  const values = forwardingValues(request.headers)
  if (!values) return false
  if (!values.present) return true
  const config = getRuntimeConfig()
  const configuredHost = publicOriginAuthority(config, protocol)
  if (!configuredHost || directHost !== configuredHost) return false
  if (values.xHost !== null && values.xHost !== directHost) return false
  if (values.xProto !== null && values.xProto !== protocol) return false
  if (values.forwarded !== null && (values.forwarded.host !== directHost || values.forwarded.proto !== protocol)) return false
  if (values.xHost !== null && values.forwarded !== null && values.xHost !== values.forwarded.host) return false
  if (values.xProto !== null && values.forwarded !== null && values.xProto !== values.forwarded.proto) return false
  return true
}

/**
 * Derive the protocol used to construct a Server Component's non-authorizing
 * UI request. headers() does not expose Request.url, so a forwarded protocol
 * is only accepted as a signal when it is complete, consistent, and matches
 * the configured public origin.
 */
export function requestBoundaryFromHeaders(headersValue: { get(name: string): string | null }): RequestBoundary | null {
  const host = canonicalAuthority(headersValue.get('host') ?? '')
  if (!host) return null
  const values = forwardingValues(headersValue)
  if (!values || !values.present) return null
  const protocol = values.xProto ?? values.forwarded?.proto ?? null
  if (!protocol || (values.xProto !== null && values.forwarded !== null && values.xProto !== values.forwarded.proto)) return null
  if (values.xHost !== null && values.xHost !== host) return null
  if (values.forwarded !== null && values.forwarded.host !== host) return null
  const config = getRuntimeConfig()
  if (publicOriginAuthority(config, protocol) !== host) return null
  return { host: headersValue.get('host') as string, protocol }
}

function actualRequestOrigin(request: Request): string | null {
  try {
    const parsed = new URL(request.url)
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    const host = strictHost(request.headers.get('host'))
    if (!host) return null
    return new URL(`${parsed.protocol}//${host}/`).origin
  } catch {
    return null
  }
}

function exactOriginHeader(request: Request, expected: string): boolean {
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== expected) return false
  const referer = request.headers.get('referer')
  if (referer !== null) {
    try { if (new URL(referer).origin !== expected) return false } catch { return false }
  }
  return true
}

function configuredLoopbackRequest(request: Request, config: RuntimeConfig): boolean {
  if (!config.publicOrigin || !config.devOperatorBootstrap || config.mode !== 'dev' || config.state !== 'configured') return false
  const actual = actualRequestOrigin(request)
  return actual === config.publicOrigin && forwardedHeadersConsistent(request)
}

export function canRenderDevBootstrapNavigation(request: Request, config: RuntimeConfig): boolean {
  if (!configuredLoopbackRequest(request, config) || !exactOriginHeader(request, config.publicOrigin as string)) return false
  return request.headers.get('sec-fetch-mode') === 'navigate' && request.headers.get('sec-fetch-dest') === 'document'
}

export function canBootstrapDevOperatorSession(request: Request, config: RuntimeConfig): boolean {
  if (!configuredLoopbackRequest(request, config) || !exactOriginHeader(request, config.publicOrigin as string)) return false
  if (request.headers.get(RUNTIME_BOOTSTRAP_HEADER) !== RUNTIME_BOOTSTRAP_VALUE) return false
  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  if (origin || referer) return true
  return request.headers.get('sec-fetch-site') === 'same-origin' && ['cors', 'same-origin', 'no-cors'].includes(request.headers.get('sec-fetch-mode') ?? '')
}

export function provisionDevOperatorSession(response: NextResponse, request: Request, config: RuntimeConfig): void {
  if (!canBootstrapDevOperatorSession(request, config) || hasValidOperatorSession(request, config) || !config.sessionSecret) return
  const identity = 'local-dev'
  const signature = createHmac('sha256', config.sessionSecret).update(identity).digest('base64url')
  let secure = false
  try { secure = new URL(request.url).protocol === 'https:' } catch { return }
  response.cookies.set({ name: 'hangar_operator_session', value: `${identity}.${signature}`, httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 3600 })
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

function projectCapabilityProbe(value: unknown): { runner_ready: boolean } | null {
  const record = safeObject(value)
  return record && typeof record.runner_ready === 'boolean' ? { runner_ready: record.runner_ready } : null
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
    return projectCapabilityProbe(body)?.runner_ready === true
  } catch { return false } finally { clearTimeout(timer) }
}

export async function getCharterBuilderCapability(request?: Request, options: CapabilityOptions = {}): Promise<RuntimeCapability> {
  const config = getRuntimeConfig()
  if (config.state === 'disabled') return { available: false, state: 'disabled' }
  if (config.state !== 'configured') return { available: false, state: 'unconfigured' }
  if (request) {
    const boundaryIsValid = actualRequestOrigin(request) === config.publicOrigin
    if (!boundaryIsValid) return { available: false, state: 'unconfigured' }
    const forwarded = hasForwardedIdentityHeaders(request)
    if (forwarded) {
      if (!options.allowExplicitDevBootstrap || options.requireSession !== false || !canBootstrapDevOperatorSession(request, config)) return { available: false, state: 'unconfigured' }
    } else if (options.allowExplicitDevBootstrap && options.requireSession === false && !canBootstrapDevOperatorSession(request, config)) {
      return { available: false, state: 'unconfigured' }
    } else if (options.requireSession !== false && !hasValidOperatorSession(request, config)) {
      return { available: false, state: 'unconfigured' }
    }
  } else if (options.requireSession !== false) {
    return { available: false, state: 'unconfigured' }
  }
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
