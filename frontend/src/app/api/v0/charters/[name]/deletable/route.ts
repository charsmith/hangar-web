import { NextRequest, NextResponse } from 'next/server'
import { getCharterDeletableInfo } from '@/lib/data/cleanup'
import { validatePathParams } from '@/lib/api/pathParams'
export const dynamic = 'force-dynamic'
function safeName(name: string): boolean {
  return (
    !!name &&
    name !== '.' &&
    name !== '..' &&
    /^-?[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) &&
    !name.includes('/') &&
    !name.includes('\\')
  )
}
function errorStatus(error: unknown): number {
  return typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number'
    ? error.status
    : 500
}
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
): Promise<NextResponse> {
  const { name } = await params
  if (!safeName(name) || !validatePathParams([name])) return NextResponse.json({ error: 'Invalid charter name' }, { status: 400 })
  try {
    return NextResponse.json(getCharterDeletableInfo(name))
  } catch (error) {
    const status = errorStatus(error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load deletion preview' },
      { status }
    )
  }
}
