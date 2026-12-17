import { NextRequest, NextResponse } from 'next/server'
import { searchImages } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { query, count } = body
    if (!query) return NextResponse.json({ error: 'query is required' }, { status: 400 })
    const results = await searchImages({ query, count: count ? Number(count) : 6 })
    return NextResponse.json({ ok: true, results })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'image search failed' }, { status: 500 })
  }
}
