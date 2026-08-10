import { NextResponse } from 'next/server'
import { getCharterBuilderCapability, randomCsrfToken } from '@/lib/runtime/charterBuilder'

export async function GET(request: Request): Promise<Response> {
  const capability = await getCharterBuilderCapability(request, { requireSession: false })
  const response = NextResponse.json(capability, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.set({ name: 'hangar_runtime_csrf', value: randomCsrfToken(), httpOnly: false, sameSite: 'lax', secure: new URL(request.url).hostname !== 'localhost' && new URL(request.url).hostname !== '127.0.0.1', path: '/' })
  return response
}
