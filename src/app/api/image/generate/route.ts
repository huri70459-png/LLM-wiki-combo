import { NextRequest, NextResponse } from 'next/server'
import { generateImage } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { prompt, size } = body
    if (!prompt) {
      return NextResponse.json({ error: 'prompt is required' }, { status: 400 })
    }
    const base64 = await generateImage({ prompt, size })
    if (!base64) {
      return NextResponse.json({ ok: false, error: 'no image returned' }, { status: 500 })
    }
    return NextResponse.json({ ok: true, base64 })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'image generation failed' }, { status: 500 })
  }
}
