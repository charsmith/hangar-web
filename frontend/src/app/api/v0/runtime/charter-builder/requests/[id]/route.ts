import { canBootstrapDevOperatorSession, getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession, csrfValid, sameOrigin, requestUrlFromParams, runnerRequest, authorization, projectCharterBuilderRequest, safeError, mapRunnerStatus } from '@/lib/runtime/charterBuilder'

interface RouteContext { params: Promise<{ id: string }> }

async function handle(request: Request, context: RouteContext, method: 'GET' | 'DELETE'): Promise<Response> {
  const config = getRuntimeConfig()
  if (config.state === 'disabled' || config.state === 'unconfigured') return safeError(403)
  const bootstrapEligible = canBootstrapDevOperatorSession(request, config)
  const hasSession = hasValidOperatorSession(request, config)
  if (!hasSession && !bootstrapEligible) return safeError(401)
  const originOkay = sameOrigin(request, config, method === 'DELETE')
  if (!originOkay) return safeError(403)
  if (method === 'DELETE' && !csrfValid(request)) return safeError(401)
  const { id } = await context.params
  const url = requestUrlFromParams(config, id)
  if (!url) return safeError(400)
  const capability = bootstrapEligible
    ? await getCharterBuilderCapability(request, { requireSession: false, allowExplicitDevBootstrap: true })
    : await getCharterBuilderCapability(request)
  if (!capability.available) return safeError(capability.state === 'unavailable' ? 503 : 403)
  try {
    const result = await runnerRequest(config, url, { method, headers: { Authorization: authorization(config) } })
    if (!result.response.ok) return safeError(mapRunnerStatus(result.response.status))
    const dto = projectCharterBuilderRequest(result.body)
    if (!dto) return safeError(502)
    return Response.json(dto, { status: result.response.status === 200 ? 200 : 202, headers: { 'Cache-Control': 'no-store' } })
  } catch { return safeError(503) }
}

export async function GET(request: Request, context: RouteContext): Promise<Response> { return handle(request, context, 'GET') }
export async function DELETE(request: Request, context: RouteContext): Promise<Response> { return handle(request, context, 'DELETE') }
