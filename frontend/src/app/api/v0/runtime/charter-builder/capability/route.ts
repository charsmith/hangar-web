import { NextResponse } from 'next/server'
import { canBootstrapDevOperatorSession, getCharterBuilderCapability, getRuntimeConfig, hasForwardedIdentityHeaders, hasValidOperatorSession, provisionDevOperatorSession, randomCsrfToken } from '@/lib/runtime/charterBuilder'

function secureRequest(request: Request): boolean {
  try { return new URL(request.url).protocol === 'https:' } catch { return false }
}

export async function GET(request: Request): Promise<Response> {
  const config = getRuntimeConfig()
  const forwarded = hasForwardedIdentityHeaders(request)
  const validSession = !forwarded && hasValidOperatorSession(request, config)
  const bootstrapEligible = !forwarded && canBootstrapDevOperatorSession(request, config)
  let capability: Awaited<ReturnType<typeof getCharterBuilderCapability>>
  if (config.state === 'disabled') capability = { available: false, state: 'disabled' }
  else if (config.state !== 'configured') capability = { available: false, state: 'unconfigured' }
  else if (forwarded || (!validSession && !bootstrapEligible)) capability = { available: false, state: 'unconfigured' }
  else capability = await getCharterBuilderCapability(request, { requireSession: true })

  const response = NextResponse.json({ available: capability.available, state: capability.state }, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.set({ name: 'hangar_runtime_csrf', value: randomCsrfToken(), httpOnly: false, sameSite: 'lax', secure: secureRequest(request), path: '/' })
  if (capability.available && bootstrapEligible) provisionDevOperatorSession(response, request, config)
  return response
}
