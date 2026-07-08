import { NextRequest, NextResponse } from 'next/server'
import { listRuns } from '@/lib/data/runs'
import type { RunOutcome } from '@/lib/types/run'

export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl
    const charter = searchParams.get('charter') ?? undefined
    const search = searchParams.get('search') ?? undefined
    const outcome = (searchParams.get('outcome') ?? undefined) as RunOutcome | undefined
    const limit = Number(searchParams.get('limit') ?? 50)
    const offset = Number(searchParams.get('offset') ?? 0)

    const result = listRuns({ charter, search, outcome, limit, offset })
    return NextResponse.json(result)
  } catch (err) {
    console.error('[/api/v0/runs]', err)
    return NextResponse.json({ error: 'Failed to list runs' }, { status: 500 })
  }
}
