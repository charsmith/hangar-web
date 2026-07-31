import { validatePathParams } from '@/lib/api/pathParams'
import { NextResponse } from 'next/server'
import { getRun } from '@/lib/data/runs'
import { getAgentSessions } from '@/lib/data/sessions'

export const dynamic = 'force-dynamic'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
): Promise<NextResponse> {
  const { charter, run_id } = await params
  if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: "Invalid path parameters" }, { status: 400 })
  try {
    const run = getRun(charter, run_id)
    if (!run) return NextResponse.json({ error: 'Run not found' }, { status: 404 })
    const members = run.kind === 'team' ? (run.members ?? []) : []
    const agents = getAgentSessions({ members }, 2000)
    return NextResponse.json({ agents })
  } catch (err) {
    console.error('GET /agents error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
