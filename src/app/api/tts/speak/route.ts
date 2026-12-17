import { NextRequest, NextResponse } from 'next/server'
import { speak } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { text, voice, speed, format } = body
    if (!text) return NextResponse.json({ error: 'text is required' }, { status: 400 })
    const base64 = await speak({ text, voice, speed: speed ? Number(speed) : undefined, format })
    if (!base64) return NextResponse.json({ ok: false, error: 'no audio returned' }, { status: 500 })
    return NextResponse.json({ ok: true, base64, format: format || 'wav' })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'tts failed' }, { status: 500 })
  }
}
