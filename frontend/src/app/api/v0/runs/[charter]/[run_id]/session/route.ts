import { NextRequest, NextResponse } from 'next/server'
import { getRunSession } from '@/lib/data/runs'
import { validatePathParams } from '@/lib/api/pathParams'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
) {
  return params.then(({ charter, run_id }) => {
    try {
      if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
      const session = getRunSession(charter, run_id)
      if (!session) return NextResponse.json({ error: 'No session data' }, { status: 404 })
      return NextResponse.json(session)
    } catch (err) {
      console.error(`[/api/v0/runs/${charter}/${run_id}/session]`, err)
      return NextResponse.json({ error: 'Failed to load session' }, { status: 500 })
    }
  })
}
