import { NextRequest, NextResponse } from 'next/server'
import { getRun } from '@/lib/data/runs'
import { validatePathParams } from '@/lib/api/pathParams'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
) {
  return params.then(({ charter, run_id }) => {
    try {
      if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
      const run = getRun(charter, run_id)
      if (!run) {
        return NextResponse.json({ error: 'Run not found' }, { status: 404 })
      }
      return NextResponse.json(run)
    } catch (err) {
      console.error(`[/api/v0/runs/${charter}/${run_id}]`, err)
      return NextResponse.json({ error: 'Failed to load run' }, { status: 500 })
    }
  })
}
