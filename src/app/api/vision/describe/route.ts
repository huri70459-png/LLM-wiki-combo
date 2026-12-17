import { NextRequest, NextResponse } from 'next/server'
import { describeImage } from '@/lib/ai'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { image, mime, prompt } = body
    if (!image || !mime) {
      return NextResponse.json({ error: 'image (base64) and mime are required' }, { status: 400 })
    }
    const description = await describeImage({ image, mime, prompt })
    return NextResponse.json({ ok: true, description })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'vision failed' }, { status: 500 })
  }
}
