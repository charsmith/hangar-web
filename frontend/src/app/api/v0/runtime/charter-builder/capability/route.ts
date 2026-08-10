import { NextResponse } from 'next/server'
import { canBootstrapDevOperatorSession, getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession, provisionDevOperatorSession, randomCsrfToken } from '@/lib/runtime/charterBuilder'

export async function GET(request: Request): Promise<Response> {
  const config = getRuntimeConfig()
  const validSession = hasValidOperatorSession(request, config)
  const bootstrapEligible = canBootstrapDevOperatorSession(request, config)
  const allowed = validSession || bootstrapEligible
  const capability = allowed
    ? await getCharterBuilderCapability(request, { requireSession: !bootstrapEligible })
    : { available: false, state: config.state === 'disabled' ? 'disabled' as const : 'unconfigured' as const }
  const response = NextResponse.json(capability, { headers: { 'Cache-Control': 'no-store' } })
  let secure = false
  try { secure = new URL(request.url).protocol === 'https:' } catch { /* malformed framework requests are not expected */ }
  response.cookies.set({ name: 'hangar_runtime_csrf', value: randomCsrfToken(), httpOnly: false, sameSite: 'lax', secure, path: '/' })
  if (capability.available && bootstrapEligible) provisionDevOperatorSession(response, request, config)
  return response
}
