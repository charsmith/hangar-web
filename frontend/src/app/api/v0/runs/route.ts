import { NextRequest, NextResponse } from 'next/server'
import { listRunsPage } from '@/lib/data/runs'
import type { DisplayStatus } from '@/lib/types/run'
export const dynamic = 'force-dynamic'
const STATUSES = new Set<DisplayStatus>([
  'starting',
  'running',
  'suspended',
  'completed',
  'failed',
  'killed',
  'partial',
  'rejected',
])
function integerParam(
  params: URLSearchParams,
  key: string,
  fallback: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER
): number | null {
  const values = params.getAll(key)
  if (values.length === 0) return fallback
  if (values.length !== 1 || !/^\d+$/.test(values[0])) return null
  const value = Number(values[0])
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : null
}
export function GET(req: NextRequest): NextResponse {
  try {
    const params = req.nextUrl.searchParams
    const canonical = params.has('page') || params.has('page_size')
    const legacy = params.has('limit') || params.has('offset')
    if (canonical && legacy)
      return NextResponse.json({ error: 'Cannot mix pagination modes' }, { status: 400 })
    let page: number | null, pageSize: number | null
    if (legacy) {
      const limit = integerParam(params, 'limit', -1, 1, 100),
        offset = integerParam(params, 'offset', -1, 0)
      if (limit === null || offset === null || limit < 1 || offset < 0 || offset % limit !== 0)
        return NextResponse.json({ error: 'Invalid pagination' }, { status: 400 })
      page = offset / limit + 1
      pageSize = limit
    } else {
      page = integerParam(params, 'page', 1, 1)
      pageSize = integerParam(params, 'page_size', 50, 1, 100)
      if (page === null || pageSize === null)
        return NextResponse.json({ error: 'Invalid pagination' }, { status: 400 })
    }
    const charter = params.get('charter') ?? undefined
    if (charter !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(charter))
      return NextResponse.json({ error: 'Invalid charter' }, { status: 400 })
    const search = params.get('search') ?? undefined
    if (search !== undefined && search.length > 200) return NextResponse.json({ error: 'Invalid search' }, { status: 400 })
    const statusValue = params.has('status') ? params.get('status') : params.get('outcome')
    if (statusValue !== null && !STATUSES.has(statusValue as DisplayStatus))
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
    return NextResponse.json(
      listRunsPage({
        page,
        page_size: pageSize,
        charter,
        search,
        status: statusValue as DisplayStatus | undefined,
      })
    )
  } catch (error) {
    console.error('[/api/v0/runs]', error)
    return NextResponse.json({ error: 'Failed to list runs' }, { status: 500 })
  }
}
