import { NextRequest, NextResponse } from 'next/server'
import { getCharter } from '@/lib/data/charters'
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
export async function DELETE(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { Allow: 'GET' } })
}
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
): Promise<NextResponse> {
  const { name } = await params
  if (!safeName(name) || !validatePathParams([name])) return NextResponse.json({ error: 'Invalid charter name' }, { status: 400 })
  try {
    const charter = getCharter(name)
    return charter
      ? NextResponse.json(charter)
      : NextResponse.json({ error: 'Charter not found' }, { status: 404 })
  } catch (error) {
    console.error(`[/api/v0/charters/${name}]`, error)
    return NextResponse.json({ error: 'Failed to load charter' }, { status: 500 })
  }
}
