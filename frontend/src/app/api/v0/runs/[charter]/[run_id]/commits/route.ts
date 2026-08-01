import { NextRequest, NextResponse } from 'next/server'
import { getRunCommits } from '@/lib/data/commits'
import { validatePathParams } from '@/lib/api/pathParams'
export const dynamic = 'force-dynamic'
function pagination(request: NextRequest): { page: number; page_size: number } | null {
  const pageValues = request.nextUrl.searchParams.getAll('page'); const sizeValues = request.nextUrl.searchParams.getAll('page_size')
  if (pageValues.length > 1 || sizeValues.length > 1) return null
  const page = pageValues[0] === undefined ? 1 : Number(pageValues[0]); const page_size = sizeValues[0] === undefined ? 25 : Number(sizeValues[0])
  if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(page_size) || page_size < 1 || page_size > 1000) return null
  return { page, page_size }
}
export async function GET(request: NextRequest, { params }: { params: Promise<{ charter: string; run_id: string }> }): Promise<NextResponse> {
  const { charter, run_id } = await params; const options = pagination(request)
  if (!validatePathParams([charter, run_id]) || !options) return NextResponse.json({ error: 'Invalid path or pagination parameters' }, { status: 400 })
  try { return NextResponse.json(await getRunCommits(charter, run_id, options)) }
  catch (error) { if (isNotFound(error)) return NextResponse.json({ error: 'Run not found' }, { status: 404 }); return NextResponse.json({ error: 'Failed to load commits' }, { status: 500 }) }
}
function isNotFound(error: unknown): boolean { return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT' }
