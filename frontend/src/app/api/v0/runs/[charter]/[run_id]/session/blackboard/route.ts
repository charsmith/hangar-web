import { validatePathParams } from '@/lib/api/pathParams'
import { NextRequest, NextResponse } from 'next/server'
import { getRunSessionMd } from '@/lib/data/runs'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
) {
  return params.then(({ charter, run_id }) => {
    if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
    try {
      const content = getRunSessionMd(charter, run_id, 'blackboard')
      if (content === null) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ content })
    } catch (err) {
      console.error(`[session/blackboard]`, err)
      return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
    }
  })
}
