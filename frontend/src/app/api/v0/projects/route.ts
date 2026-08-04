import { NextRequest, NextResponse } from 'next/server'
import { listProjectsPage } from '@/lib/data/runs'

export const dynamic = 'force-dynamic'

function integerParam(
  params: URLSearchParams,
  key: string,
  fallback: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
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
    if (canonical && legacy) return NextResponse.json({ error: 'Cannot mix pagination modes' }, { status: 400 })
    let page: number | null
    let pageSize: number | null
    if (legacy) {
      const limit = integerParam(params, 'limit', -1, 1, 100)
      const offset = integerParam(params, 'offset', -1, 0)
      if (limit === null || offset === null || limit < 1 || offset < 0 || offset % limit !== 0) return NextResponse.json({ error: 'Invalid pagination' }, { status: 400 })
      page = offset / limit + 1
      pageSize = limit
    } else {
      page = integerParam(params, 'page', 1, 1)
      pageSize = integerParam(params, 'page_size', 50, 1, 100)
    }
    if (page === null || pageSize === null) return NextResponse.json({ error: 'Invalid pagination' }, { status: 400 })
    return NextResponse.json(listProjectsPage({ page, page_size: pageSize }))
  } catch (error) {
    console.error('[/api/v0/projects]', error)
    return NextResponse.json({ error: 'Failed to list projects' }, { status: 500 })
  }
}
