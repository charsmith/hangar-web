import { NextRequest, NextResponse } from 'next/server'
import { executeCleanup } from '@/lib/data/cleanup'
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
function isBody(value: unknown): value is { deleteAgents: string[]; commitMessage: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const body = value as Record<string, unknown>
  return (
    Array.isArray(body.deleteAgents) &&
    body.deleteAgents.every((item) => typeof item === 'string') &&
    typeof body.commitMessage === 'string' &&
    body.commitMessage.trim().length > 0 &&
    body.commitMessage.length <= 500
  )
}
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
): Promise<NextResponse> {
  const { name } = await params
  if (!safeName(name) || !validatePathParams([name])) return NextResponse.json({ error: 'Invalid charter name' }, { status: 400 })
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  if (!isBody(body)) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  try {
    const result = executeCleanup(name, {
      deleteAgents: body.deleteAgents,
      commitMessage: body.commitMessage,
    })
    if (result.gitResults.some((item) => !item.success))
      return NextResponse.json(result, { status: 500 })
    return NextResponse.json(result)
  } catch (error) {
    const status = errorStatus(error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cleanup failed' },
      { status }
    )
  }
}
