import { NextRequest, NextResponse } from 'next/server'
import { transcribeAudio } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { audio } = body
    if (!audio) {
      return NextResponse.json({ error: 'audio (base64) is required' }, { status: 400 })
    }
    const text = await transcribeAudio({ audio })
    return NextResponse.json({ ok: true, text })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'asr failed' }, { status: 500 })
  }
}
