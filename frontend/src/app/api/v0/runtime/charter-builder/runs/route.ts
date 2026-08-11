import { canBootstrapDevOperatorSession, getCharterBuilderCapability, getRuntimeConfig, hasValidOperatorSession, csrfValid, sameOrigin, readTask, isSafeIdempotencyKey, runnerRequest, authorization, projectCharterBuilderRequest, safeError, mapRunnerStatus } from '@/lib/runtime/charterBuilder'

export async function POST(request: Request): Promise<Response> {
  const config = getRuntimeConfig()
  if (config.state === 'disabled' || config.state === 'unconfigured') return safeError(403)
  if (!hasValidOperatorSession(request, config)) return safeError(401)
  const originOkay = sameOrigin(request, config, true)
  if (!originOkay || !csrfValid(request)) return safeError(!originOkay ? 403 : 401)
  const task = await readTask(request)
  const key = request.headers.get('idempotency-key')
  if (!task || !key || !isSafeIdempotencyKey(key)) return safeError(400)
  const bootstrapEligible = canBootstrapDevOperatorSession(request, config)
  const capability = bootstrapEligible
    ? await getCharterBuilderCapability(request, { requireSession: false, allowExplicitDevBootstrap: true })
    : await getCharterBuilderCapability(request)
  if (!capability.available) return safeError(capability.state === 'unavailable' ? 503 : 403)
  const url = `${config.runnerUrl}/v1/charter-builder/runs`
  try {
    const result = await runnerRequest(config, url, { method: 'POST', headers: { Authorization: authorization(config), 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(task) })
    if (!result.response.ok) return safeError(mapRunnerStatus(result.response.status))
    const dto = projectCharterBuilderRequest(result.body)
    if (!dto) return safeError(502)
    return Response.json(dto, { status: result.response.status === 200 ? 200 : 202, headers: { 'Cache-Control': 'no-store' } })
  } catch { return safeError(503) }
}
