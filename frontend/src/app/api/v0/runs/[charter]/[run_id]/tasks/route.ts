import { validatePathParams } from '@/lib/api/pathParams'
import { NextResponse } from 'next/server'
import { getRunTaskLedger } from '@/lib/data/runs'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
): Promise<Response> {
  const { charter, run_id } = await params
  if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: "Invalid path parameters" }, { status: 400 })
  const ledger = getRunTaskLedger(charter, run_id)
  if (!ledger) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return NextResponse.json(ledger)
}
