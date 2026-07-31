import { NextRequest, NextResponse } from 'next/server'
import { getRunCommits } from '@/lib/data/commits'
import { validatePathParams } from '@/lib/api/pathParams'
export const dynamic = 'force-dynamic'
export async function GET(_request: NextRequest, { params }: { params: Promise<{ charter: string; run_id: string }> }): Promise<NextResponse> {
  const { charter, run_id } = await params
  if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
  try { return NextResponse.json({ data: await getRunCommits(charter, run_id) }) }
  catch (error) {
    if (isNotFound(error)) return NextResponse.json({ error: 'Run not found' }, { status: 404 })
    return NextResponse.json({ error: 'Failed to load commits' }, { status: 500 })
  }
}
function isNotFound(error: unknown): boolean { return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT' }
