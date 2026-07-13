import { NextResponse } from 'next/server'
import { getCharterStepStats } from '@/lib/data/runs'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> }
): Promise<Response> {
  const { name } = await params
  return NextResponse.json(getCharterStepStats(name))
}
