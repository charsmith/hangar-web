import { cookies, headers } from 'next/headers'
import CharterBuilderLaunch from '@/components/runtime/CharterBuilderLaunch'
import { getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession, requestBoundaryFromHeaders } from '@/lib/runtime/charterBuilder'

export function sameOriginHeaders(request: Request, expected: string): boolean {
  const origin = request.headers.get('origin')
  if (origin && origin !== expected) return false
  const referer = request.headers.get('referer')
  if (!referer) return true
  try { return new URL(referer).origin === expected } catch { return false }
}

function hasForwarded(headersValue: { get(name: string): string | null }): boolean {
  return ['x-forwarded-host', 'x-forwarded-proto', 'forwarded'].some((name) => headersValue.get(name) !== null)
}

function trustworthyDirectHost(value: string | null): boolean {
  if (!value || value.length > 255 || /[^\x21-\x7e]/.test(value) || /[\\/?#@,]/.test(value)) return false
  try {
    const parsed = new URL(`http://${value}/`)
    return parsed.host === value && parsed.pathname === '/'
  } catch { return false }
}

function configuredBoundary(boundary: { host: string; protocol: 'http:' | 'https:' }, directHost: string | null, publicOrigin: string): boolean {
  if (!trustworthyDirectHost(directHost)) return false
  try {
    const origin = new URL(publicOrigin)
    const actual = new URL(`${boundary.protocol}//${boundary.host}/`)
    const direct = new URL(`${boundary.protocol}//${directHost}/`)
    return actual.origin === origin.origin && direct.origin === actual.origin
  } catch { return false }
}

function directBoundaryFromConfiguredOrigin(host: string, publicOrigin: string): { host: string; protocol: 'http:' | 'https:' } | null {
  try {
    const protocol = new URL(publicOrigin).protocol
    if (protocol !== 'http:' && protocol !== 'https:') return null
    return { host, protocol }
  } catch { return null }
}

export default function CharterBuilderLaunchGate(): React.JSX.Element | Promise<React.JSX.Element | null> | null {
  const config = getRuntimeConfig()
  if (config.state !== 'configured' || !config.publicOrigin) return null
  return resolveGate(config)
}

async function resolveGate(config: ReturnType<typeof getRuntimeConfig>): Promise<React.JSX.Element | null> {
  const publicOrigin = config.publicOrigin
  if (publicOrigin === null) return null
  const incoming = await headers()
  const forwarded = hasForwarded(incoming)

  // Forwarding identity is an explicit local-bootstrap exception only. In
  // particular, do not read cookies (or probe) for operator/bootstrap-off
  // requests carrying it. Empty values are rejected here as a defense-in-depth
  // check; the shared parser performs the complete grammar validation.
  if ((config.mode === 'operator' || !config.devOperatorBootstrap) && forwarded) return null
  if (forwarded && ['x-forwarded-host', 'x-forwarded-proto', 'forwarded'].some((name) => incoming.get(name) === '')) return null

  const directHost = incoming.get('host')
  if (directHost === null) return null
  // With no forwarding metadata, the configured public origin supplies the
  // protocol for this non-authorizing Server Component request. This is not
  // a request authority: the direct Host remains independently validated,
  // while forwarding-present requests must use the shared strict parser.
  const boundary = forwarded
    ? requestBoundaryFromHeaders(incoming)
    : directBoundaryFromConfiguredOrigin(directHost, publicOrigin)
  if (!boundary || !configuredBoundary(boundary, directHost, publicOrigin)) return null

  let request: Request
  try { request = new Request(`${boundary.protocol}//${boundary.host}/`, { headers: incoming }) } catch { return null }
  if (!sameOriginHeaders(request, publicOrigin)) return null

  if (config.mode === 'dev' && config.devOperatorBootstrap) return <CharterBuilderLaunch capabilityAvailable />

  const cookieStore = await cookies()
  const cookieHeader = cookieStore.toString()
  const authenticatedRequest = new Request(request, { headers: { ...Object.fromEntries(request.headers.entries()), cookie: cookieHeader } })
  if (!hasValidOperatorSession(authenticatedRequest, config)) return null
  const capability = await getCharterBuilderCapability(authenticatedRequest)
  return capability.available ? <CharterBuilderLaunch capabilityAvailable /> : null
}
