import { NextRequest, NextResponse } from 'next/server'
import { getCommitDetail } from '@/lib/data/commitDetails'
import { validatePathParams } from '@/lib/api/pathParams'
import type { CommitDetailEnvelope } from '@/lib/types/commits'
export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest, { params }: { params: Promise<{ charter: string; run_id: string; hash: string }> }): Promise<NextResponse> {
  const { charter, run_id, hash } = await params
  const selector = request.nextUrl.searchParams.get('commit') ?? hash
  if (!validatePathParams([charter, run_id]) || !/^[0-9a-f]{40,64}$/i.test(selector)) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
  const values = request.nextUrl.searchParams.getAll('worktree'); if (values.length !== 1 || !/^\d{1,5}$/.test(values[0])) return NextResponse.json({ error: 'Invalid worktree index' }, { status: 400 }); const index = Number(values[0]); if (index > 10000) return NextResponse.json({ error: 'Invalid worktree index' }, { status: 400 })
  try { const result: CommitDetailEnvelope = await getCommitDetail(charter, run_id, selector, index); const status = result.state === 'missing-commit' ? 404 : result.state === 'persisted-only' || result.state === 'worktree-unavailable' ? 503 : 200; return NextResponse.json(result, { status }) } catch (error) { if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return NextResponse.json({ error: 'Run not found' }, { status: 404 }); return NextResponse.json({ error: 'Failed to load commit detail' }, { status: 500 }) }
}
