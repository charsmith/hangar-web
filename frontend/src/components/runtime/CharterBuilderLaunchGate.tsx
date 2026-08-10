import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import CharterBuilderLaunch from '@/components/runtime/CharterBuilderLaunch'
import { getCharterBuilderCapability, getRuntimeConfig } from '@/lib/runtime/charterBuilder'

/**
 * Server-only capability boundary. The client controls are not emitted unless
 * the authenticated, fixed-runner probe has completed successfully.
 *
 * The disabled/unconfigured path is deliberately synchronous. Most local
 * development and test requests have no runner configured, so they should not
 * create a suspended async child merely to discover that controls are absent.
 */
export default function CharterBuilderLaunchGate(): React.JSX.Element | Promise<React.JSX.Element | null> | null {
  if (typeof getRuntimeConfig !== 'function' || getRuntimeConfig().state !== 'configured') return null
  return resolveConfiguredCapability()
}

async function resolveConfiguredCapability(): Promise<React.JSX.Element | null> {
  const cookieStore = await cookies()
  const request = new NextRequest(process.env.HANGAR_PUBLIC_ORIGIN ?? 'http://localhost:3100', {
    headers: { cookie: cookieStore.toString() },
  })
  const capability = await getCharterBuilderCapability(request)
  return capability.available ? <CharterBuilderLaunch capabilityAvailable /> : null
}
