import { cookies, headers } from 'next/headers'
import CharterBuilderLaunch from '@/components/runtime/CharterBuilderLaunch'
import { getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession } from '@/lib/runtime/charterBuilder'

function safeHost(host: string | null): boolean {
  if (!host || host.includes('/') || host.includes('\\') || /[\s@]/.test(host)) return false
  try {
    const parsed = new URL(`http://${host}/`)
    return parsed.hostname.length > 0 && parsed.host === host
  } catch { return false }
}

function hasForwarded(headersValue: { get(name: string): string | null }): boolean {
  return ['x-forwarded-host', 'x-forwarded-proto', 'forwarded'].some((name) => headersValue.get(name) !== null)
}

export function sameOriginHeaders(request: Request, expected: string): boolean {
  const origin = request.headers.get('origin')
  if (origin && origin !== expected) return false
  const referer = request.headers.get('referer')
  if (!referer) return true
  try { return new URL(referer).origin === expected } catch { return false }
}

export default function CharterBuilderLaunchGate(): React.JSX.Element | Promise<React.JSX.Element | null> | null {
  const config = getRuntimeConfig()
  if (config.state !== 'configured' || !config.publicOrigin) return null
  return resolveGate(config)
}

async function resolveGate(config: ReturnType<typeof getRuntimeConfig>): Promise<React.JSX.Element | null> {
  const incoming = await headers()
  const host = incoming.get('host')
  if (!safeHost(host) || hasForwarded(incoming)) return null
  const safeHostValue = host as string
  let request: Request
  try { request = new Request(`http://${safeHostValue}/`, { headers: incoming }) } catch { return null }
  let configuredOrigin: URL
  try { configuredOrigin = new URL(config.publicOrigin as string) } catch { return null }
  const actual = new URL(`http://${safeHostValue}/`)
  if (configuredOrigin.hostname !== actual.hostname || configuredOrigin.port !== actual.port) return null
  if (!sameOriginHeaders(request, config.publicOrigin as string)) return null

  if (config.mode === 'dev' && config.devOperatorBootstrap) return <CharterBuilderLaunch capabilityAvailable />

  const cookieStore = await cookies()
  const cookieHeader = cookieStore.toString()
  const authenticatedRequest = new Request(request, { headers: { ...Object.fromEntries(request.headers.entries()), cookie: cookieHeader } })
  if (!hasValidOperatorSession(authenticatedRequest, config)) return null
  const capability = await getCharterBuilderCapability(authenticatedRequest)
  return capability.available ? <CharterBuilderLaunch capabilityAvailable /> : null
}
