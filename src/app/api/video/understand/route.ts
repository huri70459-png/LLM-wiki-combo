import { NextRequest, NextResponse } from 'next/server'
import { understandVideo } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { videoUrl, prompt } = body
    if (!videoUrl) return NextResponse.json({ error: 'videoUrl is required' }, { status: 400 })
    const description = await understandVideo({ videoUrl, prompt })
    return NextResponse.json({ ok: true, description })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'video understanding failed' }, { status: 500 })
  }
}
