import { NextRequest, NextResponse } from 'next/server'
import { editImage } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { image, prompt, size } = body
    if (!image || !prompt) return NextResponse.json({ error: 'image and prompt are required' }, { status: 400 })
    const base64 = await editImage({ image, prompt, size })
    if (!base64) return NextResponse.json({ ok: false, error: 'no image returned' }, { status: 500 })
    return NextResponse.json({ ok: true, base64 })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'image edit failed' }, { status: 500 })
  }
}
