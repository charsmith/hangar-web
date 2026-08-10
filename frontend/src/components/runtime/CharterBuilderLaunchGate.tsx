import { cookies, headers } from 'next/headers'
import CharterBuilderLaunch from '@/components/runtime/CharterBuilderLaunch'
import { canRenderDevBootstrapNavigation, getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession } from '@/lib/runtime/charterBuilder'

/**
 * Server-only capability boundary. Controls are emitted only after the fixed
 * runner probe succeeds; no runtime configuration is passed to the browser.
 */
export default function CharterBuilderLaunchGate(): React.JSX.Element | Promise<React.JSX.Element | null> | null {
  const config = getRuntimeConfig()
  if (config.state !== 'configured') return null
  return resolveConfiguredCapability(config)
}

async function resolveConfiguredCapability(config: ReturnType<typeof getRuntimeConfig>): Promise<React.JSX.Element | null> {
  const incoming = await headers()
  const cookieStore = await cookies()
  const host = incoming.get('host')
  if (!host || host.includes('/') || host.includes('\\')) return null

  // Direct Compose publishes the app itself. Forwarded host/protocol headers
  // are deliberately not copied because no trusted proxy is configured.
  let request: Request
  try {
    request = new Request(`http://${host}/`, {
      headers: {
        ...(incoming.get('origin') ? { origin: incoming.get('origin') as string } : {}),
        ...(incoming.get('referer') ? { referer: incoming.get('referer') as string } : {}),
        ...(incoming.get('sec-fetch-mode') ? { 'sec-fetch-mode': incoming.get('sec-fetch-mode') as string } : {}),
        ...(incoming.get('sec-fetch-dest') ? { 'sec-fetch-dest': incoming.get('sec-fetch-dest') as string } : {}),
        ...(incoming.get('sec-fetch-site') ? { 'sec-fetch-site': incoming.get('sec-fetch-site') as string } : {}),
        ...(incoming.get('cookie') ? { cookie: incoming.get('cookie') as string } : {}),
        ...(cookieStore.toString() ? { cookie: cookieStore.toString() } : {}),
      },
    })
  } catch {
    return null
  }

  const devBootstrapNavigation = config.mode === 'dev' && config.devOperatorBootstrap
  if (devBootstrapNavigation) {
    if (!canRenderDevBootstrapNavigation(request, config)) return null
  } else {
    if (!hasValidOperatorSession(request, config)) return null
    if (config.publicOrigin && new URL(request.url).origin !== config.publicOrigin) return null
  }
  const capability = await getCharterBuilderCapability(request)
  return capability.available ? <CharterBuilderLaunch capabilityAvailable /> : null
}
