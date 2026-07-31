import { validatePathParams } from '@/lib/api/pathParams'
import { NextResponse } from 'next/server'
import { getCharterStepStats } from '@/lib/data/runs'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> }
): Promise<Response> {
  const { name } = await params
  if (!validatePathParams([name])) return NextResponse.json({ error: "Invalid path parameter" }, { status: 400 })
  return NextResponse.json(getCharterStepStats(name))
}
