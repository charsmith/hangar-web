import { validatePathParams } from '@/lib/api/pathParams'
import { NextRequest, NextResponse } from 'next/server'
import { getRunInput } from '@/lib/data/runs'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
) {
  return params.then(({ charter, run_id }) => {
    if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
    try {
      const content = getRunInput(charter, run_id)
      if (content === null) {
        return NextResponse.json({ error: 'Input not found' }, { status: 404 })
      }
      return NextResponse.json({ content })
    } catch (err) {
      console.error(`[/api/v0/runs/${charter}/${run_id}/input]`, err)
      return NextResponse.json({ error: 'Failed to load input' }, { status: 500 })
    }
  })
}
