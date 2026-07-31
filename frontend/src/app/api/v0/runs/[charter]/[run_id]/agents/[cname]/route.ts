import { validatePathParams } from '@/lib/api/pathParams'
import { NextResponse } from 'next/server'
import { getAgentSession } from '@/lib/data/sessions'

export const dynamic = 'force-dynamic'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ charter: string; run_id: string; cname: string }> }
): Promise<NextResponse> {
  const { charter, run_id, cname } = await params
  if (!validatePathParams([charter, run_id, cname])) return NextResponse.json({ error: "Invalid path parameters" }, { status: 400 })
  try {
    const agent = getAgentSession(charter, run_id, cname, 5000)
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    return NextResponse.json(agent)
  } catch (err) {
    console.error('GET /agents/[cname] error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
